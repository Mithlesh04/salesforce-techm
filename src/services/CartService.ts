import { v4 as uuidv4 } from 'uuid';
import { Cart, CartItem, Order, AddItemRequest, UpdateItemRequest } from '../models/types';
import { SalesforceCartClient } from '../clients/SalesforceCartClient';
import { InMemoryStore } from '../store/InMemoryStore';
import {
  CartNotFoundError,
  CartItemNotFoundError,
  CartExpiredError,
  CartNotOpenError,
  ValidationError,
  SalesforceContextExpiredError,
} from '../errors/AppError';

/**
 * CartService — core business logic for the Telecom Cart Experience API.
 *
 * Responsibilities:
 *  - Enforce the cart state machine (OPEN → EXPIRED | CHECKED_OUT).
 *  - Detect cart expiry both proactively (stored expiresAt) and reactively
 *    (SalesforceContextExpiredError from the client).
 *  - Delegate all Salesforce context operations through SalesforceCartClient.
 *  - Keep InMemoryStore as the canonical source of truth for cart data.
 *  - Maintain correct subtotals as items are added, updated, and removed.
 */
export class CartService {
  constructor(
    private readonly sfClient: SalesforceCartClient,
    private readonly store: InMemoryStore,
  ) {}

  /**
   * Creates a new cart by establishing a Salesforce context.
   * The cart's expiresAt mirrors the SF context TTL.
   */
  async createCart(customerId: string): Promise<Cart> {
    const sfContext = await this.sfClient.createContext(customerId);
    const now = new Date();

    const cart: Cart = {
      id: uuidv4(),
      contextId: sfContext.contextId,
      customerId,
      status: 'OPEN',
      items: [],
      subtotal: 0,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      expiresAt: new Date(sfContext.expiresAt).toISOString(),
    };

    this.store.saveCart(cart);
    return cart;
  }

  /**
   * Retrieves a cart by ID.
   * Proactively checks for expiry and marks the cart EXPIRED if the TTL has passed.
   *
   * @throws {CartNotFoundError} if cartId is unknown.
   * @throws {CartExpiredError} if the cart's TTL has elapsed.
   */
  async getCart(cartId: string): Promise<Cart> {
    const cart = this.store.getCart(cartId);
    if (!cart) throw new CartNotFoundError(cartId);
    return this.checkAndUpdateExpiry(cart);
  }

  /**
   * Adds a new item to the cart and returns the updated cart.
   *
   * @throws {CartNotFoundError}
   * @throws {CartExpiredError}
   * @throws {CartNotOpenError}
   */
  async addItem(cartId: string, request: AddItemRequest): Promise<Cart> {
    const cart = await this.requireOpenCart(cartId);

    // Delegate the mutation to Salesforce; the SF side generates the itemId
    const sfCart = await this.callSalesforce(
      () =>
        this.sfClient.addItem(cart.contextId, {
          productId: request.productId,
          productType: request.productType,
          name: request.name,
          quantity: request.quantity,
          unitPrice: request.unitPrice,
        }),
      cart,
    );

    // The newly added item is always the last element in the SF cart
    const sfItem = sfCart.items[sfCart.items.length - 1];
    const newItem: CartItem = {
      id: sfItem.itemId, // Use SF-generated ID as our canonical item ID
      productId: sfItem.productId,
      productType: sfItem.productType,
      name: sfItem.name,
      quantity: sfItem.quantity,
      unitPrice: sfItem.unitPrice,
      totalPrice: sfItem.unitPrice * sfItem.quantity,
    };

    const updatedItems = [...cart.items, newItem];
    const updatedCart: Cart = {
      ...cart,
      items: updatedItems,
      subtotal: this.calculateSubtotal(updatedItems),
      updatedAt: new Date().toISOString(),
    };

    this.store.saveCart(updatedCart);
    return updatedCart;
  }

  /**
   * Updates the quantity of an existing item and recalculates the subtotal.
   *
   * @throws {CartNotFoundError}
   * @throws {CartItemNotFoundError} if itemId does not exist in the cart.
   * @throws {CartExpiredError}
   * @throws {CartNotOpenError}
   */
  async updateItem(
    cartId: string,
    itemId: string,
    request: UpdateItemRequest,
  ): Promise<Cart> {
    const cart = await this.requireOpenCart(cartId);

    const existingItem = cart.items.find((i) => i.id === itemId);
    if (!existingItem) throw new CartItemNotFoundError(itemId);

    await this.callSalesforce(
      () => this.sfClient.updateItem(cart.contextId, itemId, request.quantity),
      cart,
    );

    const updatedItems = cart.items.map((item) =>
      item.id === itemId
        ? { ...item, quantity: request.quantity, totalPrice: item.unitPrice * request.quantity }
        : item,
    );

    const updatedCart: Cart = {
      ...cart,
      items: updatedItems,
      subtotal: this.calculateSubtotal(updatedItems),
      updatedAt: new Date().toISOString(),
    };

    this.store.saveCart(updatedCart);
    return updatedCart;
  }

  /**
   * Removes an item from the cart and recalculates the subtotal.
   *
   * @throws {CartNotFoundError}
   * @throws {CartItemNotFoundError}
   * @throws {CartExpiredError}
   * @throws {CartNotOpenError}
   */
  async removeItem(cartId: string, itemId: string): Promise<Cart> {
    const cart = await this.requireOpenCart(cartId);

    const existingItem = cart.items.find((i) => i.id === itemId);
    if (!existingItem) throw new CartItemNotFoundError(itemId);

    await this.callSalesforce(
      () => this.sfClient.removeItem(cart.contextId, itemId),
      cart,
    );

    const updatedItems = cart.items.filter((i) => i.id !== itemId);
    const updatedCart: Cart = {
      ...cart,
      items: updatedItems,
      subtotal: this.calculateSubtotal(updatedItems),
      updatedAt: new Date().toISOString(),
    };

    this.store.saveCart(updatedCart);
    return updatedCart;
  }

  /**
   * Checks out the cart: validates it has items, delegates to Salesforce,
   * persists the resulting order, and marks the cart as CHECKED_OUT.
   *
   * @throws {ValidationError} if the cart is empty.
   * @throws {CartNotFoundError}
   * @throws {CartExpiredError}
   * @throws {CartNotOpenError}
   */
  async checkout(cartId: string): Promise<Order> {
    const cart = await this.requireOpenCart(cartId);

    if (cart.items.length === 0) {
      throw new ValidationError('Cannot checkout an empty cart — add at least one item first');
    }

    const sfOrder = await this.callSalesforce(
      () => this.sfClient.checkout(cart.contextId),
      cart,
    );

    const order: Order = {
      orderId: sfOrder.orderId,
      cartId,
      customerId: cart.customerId,
      items: [...cart.items],
      total: cart.subtotal,
      status: 'CONFIRMED',
      createdAt: new Date().toISOString(),
    };

    this.store.saveOrder(order);

    // Mark cart as checked out — it becomes read-only from this point
    this.store.saveCart({
      ...cart,
      status: 'CHECKED_OUT',
      updatedAt: new Date().toISOString(),
    });

    return order;
  }

  /**
   * Permanently removes a cart from the store.
   *
   * @throws {CartNotFoundError} if cartId is unknown.
   */
  async deleteCart(cartId: string): Promise<void> {
    const cart = this.store.getCart(cartId);
    if (!cart) throw new CartNotFoundError(cartId);
    this.store.deleteCart(cartId);
  }

  // ── Private helpers ─────────────────────────────────────────────────────────

  /**
   * Retrieves a cart and asserts that it is currently in OPEN status.
   * Handles proactive expiry detection.
   */
  private async requireOpenCart(cartId: string): Promise<Cart> {
    const cart = this.store.getCart(cartId);
    if (!cart) throw new CartNotFoundError(cartId);

    const checked = this.checkAndUpdateExpiry(cart);
    if (checked.status !== 'OPEN') {
      throw new CartNotOpenError(cartId, checked.status);
    }
    return checked;
  }

  /**
   * Checks whether a cart has expired and throws CartExpiredError if so.
   *
   * Two paths:
   *  A) Cart is already stored as EXPIRED (detected on a prior request) → throw immediately.
   *  B) Cart is OPEN but its TTL has elapsed (proactive detection) → persist EXPIRED, throw.
   *
   * CHECKED_OUT carts are returned as-is; the caller is responsible for rejecting mutations.
   */
  private checkAndUpdateExpiry(cart: Cart): Cart {
    // Path A — already expired in store; no store write needed
    if (cart.status === 'EXPIRED') {
      throw new CartExpiredError(cart.id);
    }
    // Path B — OPEN but TTL has passed; persist the status transition
    if (cart.status === 'OPEN' && new Date() > new Date(cart.expiresAt)) {
      const expired: Cart = {
        ...cart,
        status: 'EXPIRED',
        updatedAt: new Date().toISOString(),
      };
      this.store.saveCart(expired);
      throw new CartExpiredError(cart.id);
    }
    return cart;
  }

  /**
   * Wraps a Salesforce call and translates SalesforceContextExpiredError into
   * CartExpiredError, keeping domain errors consistent for callers.
   *
   * When the SF context has expired, the cart status is synced to EXPIRED in
   * the store before re-throwing so that subsequent reads reflect the correct state.
   */
  private async callSalesforce<T>(fn: () => Promise<T>, cart: Cart): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof SalesforceContextExpiredError) {
        this.store.saveCart({
          ...cart,
          status: 'EXPIRED',
          updatedAt: new Date().toISOString(),
        });
        throw new CartExpiredError(cart.id);
      }
      throw err;
    }
  }

  /** Sums totalPrice of all cart items. */
  private calculateSubtotal(items: CartItem[]): number {
    return items.reduce((sum, item) => sum + item.totalPrice, 0);
  }
}
