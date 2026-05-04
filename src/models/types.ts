/**
 * Shared domain types and Salesforce internal types.
 * Prices are always stored as integers (cents) to avoid floating-point rounding errors.
 */

// ── Domain enums ──────────────────────────────────────────────────────────────

/** Telecom product categories supported in a cart. */
export type ProductType = 'PLAN' | 'ADDON' | 'DEVICE' | 'SIM';

/** Lifecycle states of a cart. Terminal states are EXPIRED and CHECKED_OUT. */
export type CartStatus = 'OPEN' | 'EXPIRED' | 'CHECKED_OUT';

// ── Domain entities ───────────────────────────────────────────────────────────

/** A single line item inside a cart. */
export interface CartItem {
  /** ID mirrored from the Salesforce cart item (`sf-item-*`). */
  id: string;
  productId: string;
  productType: ProductType;
  name: string;
  quantity: number;
  /** Unit price in cents. */
  unitPrice: number;
  /** unitPrice × quantity, in cents. */
  totalPrice: number;
}

/** The canonical cart record maintained by the Experience API. */
export interface Cart {
  id: string;
  /** Salesforce context ID backing this cart. */
  contextId: string;
  customerId: string;
  status: CartStatus;
  items: CartItem[];
  /** Sum of all item totalPrices, in cents. */
  subtotal: number;
  createdAt: string; // ISO 8601
  updatedAt: string; // ISO 8601
  /** Mirrors the Salesforce context expiry. ISO 8601. */
  expiresAt: string;
}

/** A confirmed order produced by cart checkout. */
export interface Order {
  orderId: string;
  cartId: string;
  customerId: string;
  items: CartItem[];
  /** Total in cents. */
  total: number;
  status: 'CONFIRMED';
  createdAt: string; // ISO 8601
}

// ── Request payloads ──────────────────────────────────────────────────────────

export interface CreateCartRequest {
  customerId: string;
}

export interface AddItemRequest {
  productId: string;
  productType: ProductType;
  name: string;
  /** Must be a positive integer. */
  quantity: number;
  /** Must be a non-negative integer (cents). */
  unitPrice: number;
}

export interface UpdateItemRequest {
  /** Must be a positive integer. */
  quantity: number;
}

// ── Salesforce internal types (used by SalesforceCartClient) ──────────────────

/** Salesforce cart context metadata. */
export interface SFContext {
  contextId: string;
  customerId: string;
  /** Unix timestamp (ms). */
  createdAt: number;
  /** Unix timestamp (ms) at which this context expires. */
  expiresAt: number;
}

/** A single item in the Salesforce cart. */
export interface SFCartItem {
  itemId: string;
  productId: string;
  productType: ProductType;
  name: string;
  quantity: number;
  unitPrice: number;
}

/** The Salesforce cart keyed by contextId. */
export interface SFCart {
  contextId: string;
  items: SFCartItem[];
}

/** The Salesforce order produced on checkout. */
export interface SFOrder {
  orderId: string;
  contextId: string;
  status: 'CONFIRMED';
  items: SFCartItem[];
}
