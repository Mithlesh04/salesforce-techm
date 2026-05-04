import { SalesforceCartClient } from '../src/clients/SalesforceCartClient';
import { SalesforceContextExpiredError } from '../src/errors/AppError';

describe('SalesforceCartClient', () => {
  let client: SalesforceCartClient;

  beforeEach(() => {
    client = new SalesforceCartClient();
  });

  // ── createContext ──────────────────────────────────────────────────────────

  describe('createContext', () => {
    it('returns a context with a prefixed contextId', async () => {
      const ctx = await client.createContext('cust-001');
      expect(ctx.contextId).toMatch(/^sf-ctx-/);
    });

    it('stores the correct customerId', async () => {
      const ctx = await client.createContext('cust-001');
      expect(ctx.customerId).toBe('cust-001');
    });

    it('sets expiresAt in the future', async () => {
      const ctx = await client.createContext('cust-001');
      expect(ctx.expiresAt).toBeGreaterThan(Date.now());
    });

    it('generates unique contextIds for each call', async () => {
      const ctx1 = await client.createContext('cust-001');
      const ctx2 = await client.createContext('cust-001');
      expect(ctx1.contextId).not.toBe(ctx2.contextId);
    });
  });

  // ── getCart ────────────────────────────────────────────────────────────────

  describe('getCart', () => {
    it('returns an empty cart immediately after context creation', async () => {
      const ctx = await client.createContext('cust-001');
      const cart = await client.getCart(ctx.contextId);
      expect(cart.items).toHaveLength(0);
      expect(cart.contextId).toBe(ctx.contextId);
    });

    it('throws SalesforceContextExpiredError for an unknown contextId', async () => {
      await expect(client.getCart('sf-ctx-unknown')).rejects.toThrow(
        SalesforceContextExpiredError,
      );
    });

    it('throws SalesforceContextExpiredError after TTL elapses', async () => {
      const shortClient = new SalesforceCartClient(1); // 1 ms TTL
      const ctx = await shortClient.createContext('cust-001');
      await new Promise((r) => setTimeout(r, 10));
      await expect(shortClient.getCart(ctx.contextId)).rejects.toThrow(
        SalesforceContextExpiredError,
      );
    });
  });

  // ── addItem ────────────────────────────────────────────────────────────────

  describe('addItem', () => {
    it('adds an item and assigns a prefixed itemId', async () => {
      const ctx = await client.createContext('cust-001');
      const cart = await client.addItem(ctx.contextId, {
        productId: 'plan-unlimited-5g',
        productType: 'PLAN',
        name: 'Unlimited 5G Plan',
        quantity: 1,
        unitPrice: 4999,
      });
      expect(cart.items).toHaveLength(1);
      expect(cart.items[0].itemId).toMatch(/^sf-item-/);
      expect(cart.items[0].productId).toBe('plan-unlimited-5g');
    });

    it('accumulates multiple items', async () => {
      const ctx = await client.createContext('cust-001');
      await client.addItem(ctx.contextId, {
        productId: 'plan-basic',
        productType: 'PLAN',
        name: 'Basic Plan',
        quantity: 1,
        unitPrice: 2999,
      });
      const cart = await client.addItem(ctx.contextId, {
        productId: 'addon-hotspot',
        productType: 'ADDON',
        name: 'Mobile Hotspot',
        quantity: 1,
        unitPrice: 999,
      });
      expect(cart.items).toHaveLength(2);
    });

    it('throws SalesforceContextExpiredError after TTL elapses', async () => {
      const shortClient = new SalesforceCartClient(1);
      const ctx = await shortClient.createContext('cust-001');
      await new Promise((r) => setTimeout(r, 10));
      await expect(
        shortClient.addItem(ctx.contextId, {
          productId: 'plan-x',
          productType: 'PLAN',
          name: 'Plan X',
          quantity: 1,
          unitPrice: 1000,
        }),
      ).rejects.toThrow(SalesforceContextExpiredError);
    });
  });

  // ── updateItem ─────────────────────────────────────────────────────────────

  describe('updateItem', () => {
    it('updates the quantity of an existing item', async () => {
      const ctx = await client.createContext('cust-001');
      const cartAfterAdd = await client.addItem(ctx.contextId, {
        productId: 'sim-card',
        productType: 'SIM',
        name: 'SIM Card',
        quantity: 1,
        unitPrice: 500,
      });
      const itemId = cartAfterAdd.items[0].itemId;

      const updated = await client.updateItem(ctx.contextId, itemId, 3);
      expect(updated.items[0].quantity).toBe(3);
    });

    it('throws when itemId does not exist in the cart', async () => {
      const ctx = await client.createContext('cust-001');
      await expect(
        client.updateItem(ctx.contextId, 'sf-item-nonexistent', 2),
      ).rejects.toThrow();
    });

    it('throws SalesforceContextExpiredError on expired context', async () => {
      const shortClient = new SalesforceCartClient(1);
      const ctx = await shortClient.createContext('cust-001');
      await new Promise((r) => setTimeout(r, 10));
      await expect(
        shortClient.updateItem(ctx.contextId, 'sf-item-x', 2),
      ).rejects.toThrow(SalesforceContextExpiredError);
    });
  });

  // ── removeItem ─────────────────────────────────────────────────────────────

  describe('removeItem', () => {
    it('removes an existing item from the cart', async () => {
      const ctx = await client.createContext('cust-001');
      const cartAfterAdd = await client.addItem(ctx.contextId, {
        productId: 'device-iphone',
        productType: 'DEVICE',
        name: 'iPhone 15',
        quantity: 1,
        unitPrice: 99900,
      });
      const itemId = cartAfterAdd.items[0].itemId;

      const cartAfterRemove = await client.removeItem(ctx.contextId, itemId);
      expect(cartAfterRemove.items).toHaveLength(0);
    });

    it('throws when itemId does not exist', async () => {
      const ctx = await client.createContext('cust-001');
      await expect(
        client.removeItem(ctx.contextId, 'sf-item-ghost'),
      ).rejects.toThrow();
    });

    it('throws SalesforceContextExpiredError on expired context', async () => {
      const shortClient = new SalesforceCartClient(1);
      const ctx = await shortClient.createContext('cust-001');
      await new Promise((r) => setTimeout(r, 10));
      await expect(
        shortClient.removeItem(ctx.contextId, 'sf-item-x'),
      ).rejects.toThrow(SalesforceContextExpiredError);
    });
  });

  // ── checkout ───────────────────────────────────────────────────────────────

  describe('checkout', () => {
    it('returns a confirmed order with a prefixed orderId', async () => {
      const ctx = await client.createContext('cust-001');
      await client.addItem(ctx.contextId, {
        productId: 'plan-unlimited-5g',
        productType: 'PLAN',
        name: 'Unlimited 5G Plan',
        quantity: 1,
        unitPrice: 4999,
      });

      const order = await client.checkout(ctx.contextId);
      expect(order.orderId).toMatch(/^sf-order-/);
      expect(order.status).toBe('CONFIRMED');
      expect(order.items).toHaveLength(1);
      expect(order.contextId).toBe(ctx.contextId);
    });

    it('consumes the context — subsequent calls throw SalesforceContextExpiredError', async () => {
      const ctx = await client.createContext('cust-001');
      await client.checkout(ctx.contextId);
      await expect(client.getCart(ctx.contextId)).rejects.toThrow(
        SalesforceContextExpiredError,
      );
    });

    it('throws SalesforceContextExpiredError on expired context', async () => {
      const shortClient = new SalesforceCartClient(1);
      const ctx = await shortClient.createContext('cust-001');
      await new Promise((r) => setTimeout(r, 10));
      await expect(shortClient.checkout(ctx.contextId)).rejects.toThrow(
        SalesforceContextExpiredError,
      );
    });
  });

  // ── getContextTtl ──────────────────────────────────────────────────────────

  describe('getContextTtl', () => {
    it('returns a positive number for a valid, non-expired context', async () => {
      const ctx = await client.createContext('cust-001');
      expect(client.getContextTtl(ctx.contextId)).toBeGreaterThan(0);
    });

    it('returns -1 for an unknown contextId', () => {
      expect(client.getContextTtl('sf-ctx-ghost')).toBe(-1);
    });

    it('returns -1 after TTL elapses', async () => {
      const shortClient = new SalesforceCartClient(1);
      const ctx = await shortClient.createContext('cust-001');
      await new Promise((r) => setTimeout(r, 10));
      expect(shortClient.getContextTtl(ctx.contextId)).toBe(-1);
    });
  });
});
