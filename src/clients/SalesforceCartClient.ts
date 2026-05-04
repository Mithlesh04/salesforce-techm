import { v4 as uuidv4 } from 'uuid';
import { SFContext, SFCart, SFCartItem, SFOrder } from '../models/types';
import { SalesforceContextExpiredError } from '../errors/AppError';

/** Default context TTL: 30 minutes, matching a typical Salesforce session window. */
const DEFAULT_CONTEXT_TTL_MS = 30 * 60 * 1000;

/**
 * Test double for the Salesforce Cart Context API.
 *
 * Simulates realistic Salesforce cart behavior:
 *  - Creates non-persistent cart contexts keyed by a generated contextId.
 *  - Enforces context TTL — any operation on an expired context throws
 *    SalesforceContextExpiredError.
 *  - Consuming the context (checkout) removes it from internal state so that
 *    subsequent calls correctly report expiry.
 *
 * The `contextTtlMs` constructor parameter allows tests to use very short TTLs
 * to exercise expiry paths without sleeping for 30 minutes.
 */
export class SalesforceCartClient {
  private readonly contexts = new Map<string, SFContext>();
  private readonly carts = new Map<string, SFCart>(); // keyed by contextId
  private readonly contextTtlMs: number;

  constructor(contextTtlMs: number = DEFAULT_CONTEXT_TTL_MS) {
    this.contextTtlMs = contextTtlMs;
  }

  /**
   * Creates a new cart context for a customer.
   * Each call produces a unique contextId and an initially empty cart.
   */
  async createContext(customerId: string): Promise<SFContext> {
    const contextId = `sf-ctx-${uuidv4()}`;
    const now = Date.now();
    const context: SFContext = {
      contextId,
      customerId,
      createdAt: now,
      expiresAt: now + this.contextTtlMs,
    };
    this.contexts.set(contextId, context);
    this.carts.set(contextId, { contextId, items: [] });
    return { ...context };
  }

  /**
   * Returns the cart for a given context.
   *
   * @throws {SalesforceContextExpiredError} if the context is unknown or expired.
   */
  async getCart(contextId: string): Promise<SFCart> {
    this.validateContext(contextId);
    const cart = this.carts.get(contextId)!;
    return this.cloneCart(cart);
  }

  /**
   * Adds an item to the cart.  The Salesforce side generates the itemId.
   *
   * @throws {SalesforceContextExpiredError} if the context is unknown or expired.
   */
  async addItem(
    contextId: string,
    item: Omit<SFCartItem, 'itemId'>,
  ): Promise<SFCart> {
    this.validateContext(contextId);
    const cart = this.carts.get(contextId)!;
    const newItem: SFCartItem = { itemId: `sf-item-${uuidv4()}`, ...item };
    cart.items.push(newItem);
    return this.cloneCart(cart);
  }

  /**
   * Updates the quantity of an existing item.
   *
   * @throws {SalesforceContextExpiredError} if the context is unknown or expired.
   * @throws {Error} if the itemId does not exist in the cart.
   */
  async updateItem(
    contextId: string,
    itemId: string,
    quantity: number,
  ): Promise<SFCart> {
    this.validateContext(contextId);
    const cart = this.carts.get(contextId)!;
    const item = cart.items.find((i) => i.itemId === itemId);
    if (!item) {
      throw new Error(`Salesforce cart item '${itemId}' not found`);
    }
    item.quantity = quantity;
    return this.cloneCart(cart);
  }

  /**
   * Removes an item from the cart.
   *
   * @throws {SalesforceContextExpiredError} if the context is unknown or expired.
   * @throws {Error} if the itemId does not exist in the cart.
   */
  async removeItem(contextId: string, itemId: string): Promise<SFCart> {
    this.validateContext(contextId);
    const cart = this.carts.get(contextId)!;
    const index = cart.items.findIndex((i) => i.itemId === itemId);
    if (index === -1) {
      throw new Error(`Salesforce cart item '${itemId}' not found`);
    }
    cart.items.splice(index, 1);
    return this.cloneCart(cart);
  }

  /**
   * Submits the cart for checkout, generating a confirmed order.
   * The context is consumed (deleted) after a successful checkout — any
   * subsequent call with the same contextId will receive SalesforceContextExpiredError.
   *
   * @throws {SalesforceContextExpiredError} if the context is unknown or expired.
   */
  async checkout(contextId: string): Promise<SFOrder> {
    this.validateContext(contextId);
    const cart = this.carts.get(contextId)!;
    const order: SFOrder = {
      orderId: `sf-order-${uuidv4()}`,
      contextId,
      status: 'CONFIRMED',
      items: cart.items.map((i) => ({ ...i })),
    };
    // Consume the context — it is non-persistent and cannot be reused
    this.contexts.delete(contextId);
    this.carts.delete(contextId);
    return order;
  }

  /**
   * Returns the remaining TTL in milliseconds for a context.
   * Returns -1 if the context is unknown or already expired.
   * Useful for diagnostics and assertions in tests.
   */
  getContextTtl(contextId: string): number {
    const context = this.contexts.get(contextId);
    if (!context) return -1;
    const remaining = context.expiresAt - Date.now();
    return remaining > 0 ? remaining : -1;
  }

  // ── Private helpers ─────────────────────────────────────────────────────────

  /**
   * Validates that a context exists and its TTL has not elapsed.
   * Purges the expired context from internal state on failure so that
   * subsequent calls with the same ID also fail immediately.
   *
   * @throws {SalesforceContextExpiredError}
   */
  private validateContext(contextId: string): void {
    const context = this.contexts.get(contextId);
    if (!context) {
      throw new SalesforceContextExpiredError(contextId);
    }
    if (Date.now() > context.expiresAt) {
      // Purge stale state eagerly
      this.contexts.delete(contextId);
      this.carts.delete(contextId);
      throw new SalesforceContextExpiredError(contextId);
    }
  }

  /** Returns a deep-enough copy of a cart to prevent external mutation. */
  private cloneCart(cart: SFCart): SFCart {
    return { ...cart, items: cart.items.map((i) => ({ ...i })) };
  }
}
