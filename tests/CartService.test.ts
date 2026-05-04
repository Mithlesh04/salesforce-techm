import { CartService } from '../src/services/CartService';
import { SalesforceCartClient } from '../src/clients/SalesforceCartClient';
import { InMemoryStore } from '../src/store/InMemoryStore';
import {
  CartNotFoundError,
  CartItemNotFoundError,
  CartExpiredError,
  CartNotOpenError,
  ValidationError,
} from '../src/errors/AppError';

// ── Helpers ────────────────────────────────────────────────────────────────────

/** Creates a fresh service stack with default (30-min) TTL. */
function makeService() {
  const sfClient = new SalesforceCartClient();
  const store = new InMemoryStore();
  const service = new CartService(sfClient, store);
  return { service, sfClient, store };
}

/** Creates a fresh service stack with a very short context TTL for expiry tests. */
function makeShortTtlService(ttlMs = 1) {
  const sfClient = new SalesforceCartClient(ttlMs);
  const store = new InMemoryStore();
  const service = new CartService(sfClient, store);
  return { service, store };
}

const sampleItem = {
  productId: 'plan-unlimited-5g',
  productType: 'PLAN' as const,
  name: 'Unlimited 5G Plan',
  quantity: 1,
  unitPrice: 4999,
};

// ── createCart ─────────────────────────────────────────────────────────────────

describe('CartService.createCart', () => {
  it('creates a cart with OPEN status and zero subtotal', async () => {
    const { service } = makeService();
    const cart = await service.createCart('cust-001');

    expect(cart.status).toBe('OPEN');
    expect(cart.customerId).toBe('cust-001');
    expect(cart.items).toHaveLength(0);
    expect(cart.subtotal).toBe(0);
  });

  it('mirrors the Salesforce contextId prefix', async () => {
    const { service } = makeService();
    const cart = await service.createCart('cust-001');
    expect(cart.contextId).toMatch(/^sf-ctx-/);
  });

  it('sets expiresAt in the future', async () => {
    const { service } = makeService();
    const cart = await service.createCart('cust-001');
    expect(new Date(cart.expiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it('persists the cart in the store', async () => {
    const { service, store } = makeService();
    const cart = await service.createCart('cust-001');
    expect(store.getCart(cart.id)).toBeDefined();
  });

  it('generates unique cart IDs for each call', async () => {
    const { service } = makeService();
    const c1 = await service.createCart('cust-001');
    const c2 = await service.createCart('cust-001');
    expect(c1.id).not.toBe(c2.id);
  });
});

// ── getCart ────────────────────────────────────────────────────────────────────

describe('CartService.getCart', () => {
  it('returns the cart for a known cartId', async () => {
    const { service } = makeService();
    const created = await service.createCart('cust-001');
    const found = await service.getCart(created.id);
    expect(found.id).toBe(created.id);
  });

  it('throws CartNotFoundError for an unknown cartId', async () => {
    const { service } = makeService();
    await expect(service.getCart('cart-ghost')).rejects.toThrow(CartNotFoundError);
  });

  it('throws CartExpiredError when the cart TTL has elapsed', async () => {
    const { service, store } = makeShortTtlService();
    const cart = await service.createCart('cust-001');
    await new Promise((r) => setTimeout(r, 10));
    await expect(service.getCart(cart.id)).rejects.toThrow(CartExpiredError);
    // Verify the store was updated to EXPIRED
    expect(store.getCart(cart.id)?.status).toBe('EXPIRED');
  });

  it('throws CartExpiredError on every subsequent call once a cart is stored as EXPIRED', async () => {
    const { service } = makeShortTtlService();
    const cart = await service.createCart('cust-001');
    await new Promise((r) => setTimeout(r, 10));
    // First call: proactive detection marks cart as EXPIRED in store
    await expect(service.getCart(cart.id)).rejects.toThrow(CartExpiredError);
    // Second call: cart is already EXPIRED in store — must still throw, not return 200
    await expect(service.getCart(cart.id)).rejects.toThrow(CartExpiredError);
  });
});

// ── addItem ────────────────────────────────────────────────────────────────────

describe('CartService.addItem', () => {
  it('adds an item and returns the updated cart', async () => {
    const { service } = makeService();
    const cart = await service.createCart('cust-001');
    const updated = await service.addItem(cart.id, sampleItem);

    expect(updated.items).toHaveLength(1);
    expect(updated.items[0].productId).toBe('plan-unlimited-5g');
    expect(updated.items[0].totalPrice).toBe(4999);
    expect(updated.subtotal).toBe(4999);
  });

  it('correctly calculates subtotal for multiple items', async () => {
    const { service } = makeService();
    const cart = await service.createCart('cust-001');
    await service.addItem(cart.id, sampleItem); // 4999
    const updated = await service.addItem(cart.id, {
      productId: 'addon-hotspot',
      productType: 'ADDON',
      name: 'Mobile Hotspot',
      quantity: 2,
      unitPrice: 999, // 2 × 999 = 1998
    });

    expect(updated.items).toHaveLength(2);
    expect(updated.subtotal).toBe(4999 + 1998);
  });

  it('uses the Salesforce-generated itemId as the canonical item id', async () => {
    const { service } = makeService();
    const cart = await service.createCart('cust-001');
    const updated = await service.addItem(cart.id, sampleItem);
    expect(updated.items[0].id).toMatch(/^sf-item-/);
  });

  it('throws CartNotFoundError for an unknown cartId', async () => {
    const { service } = makeService();
    await expect(service.addItem('cart-ghost', sampleItem)).rejects.toThrow(CartNotFoundError);
  });

  it('throws CartExpiredError when SF context has expired', async () => {
    const { service } = makeShortTtlService();
    const cart = await service.createCart('cust-001');
    await new Promise((r) => setTimeout(r, 10));
    await expect(service.addItem(cart.id, sampleItem)).rejects.toThrow(CartExpiredError);
  });

  it('throws CartNotOpenError when cart is already CHECKED_OUT', async () => {
    const { service } = makeService();
    const cart = await service.createCart('cust-001');
    const withItem = await service.addItem(cart.id, sampleItem);
    await service.checkout(withItem.id);
    await expect(service.addItem(cart.id, sampleItem)).rejects.toThrow(CartNotOpenError);
  });
});

// ── updateItem ─────────────────────────────────────────────────────────────────

describe('CartService.updateItem', () => {
  it('updates quantity and recalculates totalPrice and subtotal', async () => {
    const { service } = makeService();
    const cart = await service.createCart('cust-001');
    const withItem = await service.addItem(cart.id, {
      productId: 'sim-card',
      productType: 'SIM',
      name: 'SIM Card',
      quantity: 1,
      unitPrice: 500,
    });
    const itemId = withItem.items[0].id;

    const updated = await service.updateItem(cart.id, itemId, { quantity: 3 });
    expect(updated.items[0].quantity).toBe(3);
    expect(updated.items[0].totalPrice).toBe(1500);
    expect(updated.subtotal).toBe(1500);
  });

  it('does not mutate other items when one is updated', async () => {
    const { service } = makeService();
    const cart = await service.createCart('cust-001');
    await service.addItem(cart.id, { ...sampleItem, productId: 'plan-a', unitPrice: 1000 });
    const withSecond = await service.addItem(cart.id, {
      productId: 'addon-x',
      productType: 'ADDON',
      name: 'Addon X',
      quantity: 1,
      unitPrice: 500,
    });
    const secondItemId = withSecond.items[1].id;

    const updated = await service.updateItem(cart.id, secondItemId, { quantity: 4 });
    expect(updated.items[0].quantity).toBe(1); // unchanged
    expect(updated.items[1].quantity).toBe(4); // updated
    expect(updated.subtotal).toBe(1000 + 4 * 500);
  });

  it('throws CartItemNotFoundError for an unknown itemId', async () => {
    const { service } = makeService();
    const cart = await service.createCart('cust-001');
    await expect(
      service.updateItem(cart.id, 'sf-item-ghost', { quantity: 2 }),
    ).rejects.toThrow(CartItemNotFoundError);
  });

  it('throws CartNotFoundError for an unknown cartId', async () => {
    const { service } = makeService();
    await expect(
      service.updateItem('cart-ghost', 'sf-item-x', { quantity: 2 }),
    ).rejects.toThrow(CartNotFoundError);
  });
});

// ── removeItem ─────────────────────────────────────────────────────────────────

describe('CartService.removeItem', () => {
  it('removes an item and zeroes the subtotal when the cart becomes empty', async () => {
    const { service } = makeService();
    const cart = await service.createCart('cust-001');
    const withItem = await service.addItem(cart.id, sampleItem);
    const itemId = withItem.items[0].id;

    const updated = await service.removeItem(cart.id, itemId);
    expect(updated.items).toHaveLength(0);
    expect(updated.subtotal).toBe(0);
  });

  it('removes only the targeted item when multiple exist', async () => {
    const { service } = makeService();
    const cart = await service.createCart('cust-001');
    const first = await service.addItem(cart.id, { ...sampleItem, productId: 'plan-a', unitPrice: 1000 });
    const second = await service.addItem(cart.id, {
      productId: 'addon-b',
      productType: 'ADDON',
      name: 'Addon B',
      quantity: 1,
      unitPrice: 500,
    });
    const firstItemId = first.items[0].id;
    const secondItemId = second.items[1].id;

    const updated = await service.removeItem(cart.id, firstItemId);
    expect(updated.items).toHaveLength(1);
    expect(updated.items[0].id).toBe(secondItemId);
    expect(updated.subtotal).toBe(500);
  });

  it('throws CartItemNotFoundError for an unknown itemId', async () => {
    const { service } = makeService();
    const cart = await service.createCart('cust-001');
    await expect(
      service.removeItem(cart.id, 'sf-item-ghost'),
    ).rejects.toThrow(CartItemNotFoundError);
  });

  it('throws CartExpiredError when SF context has expired', async () => {
    const { service } = makeShortTtlService();
    const cart = await service.createCart('cust-001');
    // Can't add item and then expire — add synchronously before sleeping
    await new Promise((r) => setTimeout(r, 10));
    await expect(service.removeItem(cart.id, 'sf-item-x')).rejects.toThrow(
      CartExpiredError,
    );
  });
});

// ── checkout ───────────────────────────────────────────────────────────────────

describe('CartService.checkout', () => {
  it('returns a CONFIRMED order with correct totals', async () => {
    const { service } = makeService();
    const cart = await service.createCart('cust-001');
    await service.addItem(cart.id, sampleItem);

    const order = await service.checkout(cart.id);
    expect(order.status).toBe('CONFIRMED');
    expect(order.cartId).toBe(cart.id);
    expect(order.customerId).toBe('cust-001');
    expect(order.total).toBe(4999);
    expect(order.orderId).toMatch(/^sf-order-/);
  });

  it('marks the cart as CHECKED_OUT after successful checkout', async () => {
    const { service, store } = makeService();
    const cart = await service.createCart('cust-001');
    await service.addItem(cart.id, sampleItem);
    await service.checkout(cart.id);

    expect(store.getCart(cart.id)?.status).toBe('CHECKED_OUT');
  });

  it('throws ValidationError when cart is empty', async () => {
    const { service } = makeService();
    const cart = await service.createCart('cust-001');
    await expect(service.checkout(cart.id)).rejects.toThrow(ValidationError);
  });

  it('throws CartNotOpenError when cart is already CHECKED_OUT', async () => {
    const { service } = makeService();
    const cart = await service.createCart('cust-001');
    await service.addItem(cart.id, sampleItem);
    await service.checkout(cart.id);
    await expect(service.checkout(cart.id)).rejects.toThrow(CartNotOpenError);
  });

  it('throws CartNotFoundError for an unknown cartId', async () => {
    const { service } = makeService();
    await expect(service.checkout('cart-ghost')).rejects.toThrow(CartNotFoundError);
  });

  it('throws CartExpiredError when SF context has expired', async () => {
    const { service } = makeShortTtlService();
    const cart = await service.createCart('cust-001');
    await new Promise((r) => setTimeout(r, 10));
    await expect(service.checkout(cart.id)).rejects.toThrow(CartExpiredError);
  });
});

// ── deleteCart ─────────────────────────────────────────────────────────────────

describe('CartService.deleteCart', () => {
  it('removes the cart from the store', async () => {
    const { service, store } = makeService();
    const cart = await service.createCart('cust-001');
    await service.deleteCart(cart.id);
    expect(store.getCart(cart.id)).toBeUndefined();
  });

  it('throws CartNotFoundError for an unknown cartId', async () => {
    const { service } = makeService();
    await expect(service.deleteCart('cart-ghost')).rejects.toThrow(CartNotFoundError);
  });
});

// ── callSalesforce: SalesforceContextExpiredError handler ───────────────────────

describe('CartService - callSalesforce SalesforceContextExpiredError branch', () => {
  /**
   * When the SF client itself throws SalesforceContextExpiredError (e.g. the SF side
   * invalidated the context externally), callSalesforce must:
   *  - Mark the cart as EXPIRED in the store.
   *  - Re-throw as CartExpiredError.
   */
  it('marks cart EXPIRED and throws CartExpiredError when SF client throws SalesforceContextExpiredError', async () => {
    const store = new InMemoryStore();
    const { SalesforceContextExpiredError } = await import('../src/errors/AppError');

    const mockSfClient = {
      createContext: async (customerId: string) => ({
        contextId: 'sf-ctx-mock',
        customerId,
        createdAt: Date.now(),
        expiresAt: Date.now() + 60_000,
      }),
      addItem: async (): Promise<never> => {
        throw new SalesforceContextExpiredError('sf-ctx-mock');
      },
    } as unknown as import('../src/clients/SalesforceCartClient').SalesforceCartClient;

    const service = new CartService(mockSfClient, store);
    const cart = await service.createCart('cust-001');

    // callSalesforce should catch SalesforceContextExpiredError, mark the cart EXPIRED,
    // and surface it as CartExpiredError (410)
    await expect(service.addItem(cart.id, sampleItem)).rejects.toThrow(CartExpiredError);
    expect(store.getCart(cart.id)?.status).toBe('EXPIRED');
  });
});

// ── Unexpected Salesforce errors (callSalesforce re-throw path) ────────────────

describe('CartService - unexpected Salesforce errors', () => {
  /**
   * When the SF client throws an error that is NOT a SalesforceContextExpiredError
   * (e.g. a transient network failure), CartService must:
   *  - Re-throw the original error unchanged.
   *  - NOT mark the cart as EXPIRED (the context may still be alive).
   */
  it('re-throws non-expiry Salesforce errors and leaves cart OPEN', async () => {
    const store = new InMemoryStore();
    const networkError = new Error('SF network timeout');

    // Stub: createContext works normally; addItem always throws a generic error
    const mockSfClient = {
      createContext: async (customerId: string) => ({
        contextId: 'sf-ctx-mock',
        customerId,
        createdAt: Date.now(),
        expiresAt: Date.now() + 60_000,
      }),
      addItem: async (): Promise<never> => {
        throw networkError;
      },
    } as unknown as import('../src/clients/SalesforceCartClient').SalesforceCartClient;

    const service = new CartService(mockSfClient, store);
    const cart = await service.createCart('cust-001');

    await expect(service.addItem(cart.id, sampleItem)).rejects.toThrow('SF network timeout');

    // Cart status must remain OPEN — only SalesforceContextExpiredError should mark it EXPIRED
    expect(store.getCart(cart.id)?.status).toBe('OPEN');
  });
});
