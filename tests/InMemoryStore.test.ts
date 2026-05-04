import { InMemoryStore } from '../src/store/InMemoryStore';
import { Cart, Order, CartItem } from '../src/models/types';

/**
 * Unit tests for InMemoryStore.
 * Verifies copy-on-read/write isolation and all CRUD operations.
 */

// ── Helpers ────────────────────────────────────────────────────────────────────

const sampleItem: CartItem = {
  id: 'sf-item-001',
  productId: 'plan-5g',
  productType: 'PLAN',
  name: 'Unlimited 5G Plan',
  quantity: 1,
  unitPrice: 4999,
  totalPrice: 4999,
};

function makeCart(overrides: Partial<Cart> = {}): Cart {
  return {
    id: 'cart-001',
    contextId: 'sf-ctx-001',
    customerId: 'cust-001',
    status: 'OPEN',
    items: [{ ...sampleItem }],
    subtotal: 4999,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    ...overrides,
  };
}

function makeOrder(overrides: Partial<Order> = {}): Order {
  return {
    orderId: 'sf-order-001',
    cartId: 'cart-001',
    customerId: 'cust-001',
    items: [{ ...sampleItem }],
    total: 4999,
    status: 'CONFIRMED',
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

// ── Cart operations ────────────────────────────────────────────────────────────

describe('InMemoryStore - cart operations', () => {
  let store: InMemoryStore;
  beforeEach(() => { store = new InMemoryStore(); });

  it('saveCart and getCart round-trip', () => {
    const cart = makeCart();
    store.saveCart(cart);
    const retrieved = store.getCart(cart.id);
    expect(retrieved).toBeDefined();
    expect(retrieved?.id).toBe(cart.id);
    expect(retrieved?.subtotal).toBe(4999);
  });

  it('getCart returns undefined for an unknown cartId', () => {
    expect(store.getCart('cart-ghost')).toBeUndefined();
  });

  it('getCart returns a copy — external mutation does not affect the store', () => {
    const cart = makeCart();
    store.saveCart(cart);
    const copy = store.getCart(cart.id)!;
    copy.subtotal = 99999;
    copy.items[0].unitPrice = 1;
    // Store should remain unchanged
    expect(store.getCart(cart.id)?.subtotal).toBe(4999);
    expect(store.getCart(cart.id)?.items[0].unitPrice).toBe(4999);
  });

  it('saveCart is copy-on-write — mutating the original after save does not affect the store', () => {
    const cart = makeCart();
    store.saveCart(cart);
    // Mutate the original object after saving
    cart.subtotal = 0;
    cart.items[0].unitPrice = 0;
    expect(store.getCart(cart.id)?.subtotal).toBe(4999);
    expect(store.getCart(cart.id)?.items[0].unitPrice).toBe(4999);
  });

  it('saveCart overwrites an existing cart with the same id', () => {
    const cart = makeCart();
    store.saveCart(cart);
    store.saveCart({ ...cart, status: 'CHECKED_OUT' });
    expect(store.getCart(cart.id)?.status).toBe('CHECKED_OUT');
  });

  it('deleteCart removes the cart and returns true', () => {
    const cart = makeCart();
    store.saveCart(cart);
    expect(store.deleteCart(cart.id)).toBe(true);
    expect(store.getCart(cart.id)).toBeUndefined();
  });

  it('deleteCart returns false for an unknown cartId', () => {
    expect(store.deleteCart('cart-ghost')).toBe(false);
  });

  it('getAllCarts returns all stored carts as copies', () => {
    const cart1 = makeCart({ id: 'cart-001' });
    const cart2 = makeCart({ id: 'cart-002', customerId: 'cust-002' });
    store.saveCart(cart1);
    store.saveCart(cart2);

    const all = store.getAllCarts();
    expect(all).toHaveLength(2);
    const ids = all.map((c) => c.id);
    expect(ids).toContain('cart-001');
    expect(ids).toContain('cart-002');
  });

  it('getAllCarts returns copies — external mutation does not affect the store', () => {
    const cart = makeCart();
    store.saveCart(cart);
    const all = store.getAllCarts();
    all[0].subtotal = 0;
    all[0].items[0].unitPrice = 0;
    expect(store.getCart(cart.id)?.subtotal).toBe(4999);
  });

  it('getAllCarts returns empty array when store is empty', () => {
    expect(store.getAllCarts()).toHaveLength(0);
  });
});

// ── Order operations ───────────────────────────────────────────────────────────

describe('InMemoryStore - order operations', () => {
  let store: InMemoryStore;
  beforeEach(() => { store = new InMemoryStore(); });

  it('saveOrder and getOrder round-trip', () => {
    const order = makeOrder();
    store.saveOrder(order);
    const retrieved = store.getOrder(order.orderId);
    expect(retrieved).toBeDefined();
    expect(retrieved?.orderId).toBe(order.orderId);
    expect(retrieved?.total).toBe(4999);
    expect(retrieved?.status).toBe('CONFIRMED');
  });

  it('getOrder returns undefined for an unknown orderId', () => {
    expect(store.getOrder('sf-order-ghost')).toBeUndefined();
  });

  it('getOrder returns a copy — external mutation does not affect the store', () => {
    const order = makeOrder();
    store.saveOrder(order);
    const copy = store.getOrder(order.orderId)!;
    copy.total = 0;
    copy.items[0].unitPrice = 0;
    expect(store.getOrder(order.orderId)?.total).toBe(4999);
    expect(store.getOrder(order.orderId)?.items[0].unitPrice).toBe(4999);
  });

  it('saveOrder is copy-on-write — mutating original after save does not affect the store', () => {
    const order = makeOrder();
    store.saveOrder(order);
    order.total = 0;
    order.items[0].unitPrice = 0;
    expect(store.getOrder(order.orderId)?.total).toBe(4999);
  });
});

// ── clear ──────────────────────────────────────────────────────────────────────

describe('InMemoryStore.clear', () => {
  it('removes all carts and orders', () => {
    const store = new InMemoryStore();
    store.saveCart(makeCart());
    store.saveOrder(makeOrder());

    store.clear();

    expect(store.getCart('cart-001')).toBeUndefined();
    expect(store.getOrder('sf-order-001')).toBeUndefined();
    expect(store.getAllCarts()).toHaveLength(0);
  });
});
