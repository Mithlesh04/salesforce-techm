import { Cart, Order } from '../models/types';

/**
 * Simple Map-backed in-memory store for carts and orders.
 *
 * All reads and writes return / accept shallow copies so that callers cannot
 * accidentally mutate the stored objects. The store contains no business logic.
 */
export class InMemoryStore {
  private readonly carts = new Map<string, Cart>();
  private readonly orders = new Map<string, Order>();

  // ── Cart operations ─────────────────────────────────────────────────────────

  /** Persist (or overwrite) a cart. Stores a shallow copy. */
  saveCart(cart: Cart): void {
    this.carts.set(cart.id, { ...cart, items: cart.items.map((i) => ({ ...i })) });
  }

  /** Returns a shallow copy of the cart, or undefined if not found. */
  getCart(cartId: string): Cart | undefined {
    const cart = this.carts.get(cartId);
    if (!cart) return undefined;
    return { ...cart, items: cart.items.map((i) => ({ ...i })) };
  }

  /** Removes a cart. Returns true if it existed. */
  deleteCart(cartId: string): boolean {
    return this.carts.delete(cartId);
  }

  /** Returns shallow copies of all stored carts. */
  getAllCarts(): Cart[] {
    return Array.from(this.carts.values()).map((c) => ({
      ...c,
      items: c.items.map((i) => ({ ...i })),
    }));
  }

  // ── Order operations ────────────────────────────────────────────────────────

  /** Persist an order. Stores a shallow copy. */
  saveOrder(order: Order): void {
    this.orders.set(order.orderId, { ...order, items: order.items.map((i) => ({ ...i })) });
  }

  /** Returns a shallow copy of the order, or undefined if not found. */
  getOrder(orderId: string): Order | undefined {
    const order = this.orders.get(orderId);
    if (!order) return undefined;
    return { ...order, items: order.items.map((i) => ({ ...i })) };
  }

  // ── Test utilities ──────────────────────────────────────────────────────────

  /** Clears all data. Useful for resetting state between unit tests. */
  clear(): void {
    this.carts.clear();
    this.orders.clear();
  }
}
