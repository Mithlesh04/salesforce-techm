/**
 * Typed error hierarchy for the Telecom Cart API.
 *
 * All errors extend AppError which carries an HTTP status code and a machine-
 * readable error code. The errorHandler middleware maps these directly to
 * structured JSON responses without any switch statements in route handlers.
 */

/** Base application error. All domain errors extend this class. */
export class AppError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly code: string,
  ) {
    super(message);
    this.name = 'AppError';
    // Restore prototype chain (required when extending built-ins in TypeScript)
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** Cart ID does not exist in the store. HTTP 404. */
export class CartNotFoundError extends AppError {
  constructor(cartId: string) {
    super(`Cart '${cartId}' not found`, 404, 'CART_NOT_FOUND');
  }
}

/** Item ID is not present in the specified cart. HTTP 404. */
export class CartItemNotFoundError extends AppError {
  constructor(itemId: string) {
    super(`Item '${itemId}' was not found in the cart`, 404, 'ITEM_NOT_FOUND');
  }
}

/**
 * Cart TTL has elapsed — either detected proactively via the stored expiresAt
 * timestamp, or reactively when Salesforce rejects the context. HTTP 410.
 */
export class CartExpiredError extends AppError {
  constructor(cartId: string) {
    super(`Cart '${cartId}' has expired and can no longer be modified`, 410, 'CART_EXPIRED');
  }
}

/**
 * Operation requires the cart to be in OPEN status.
 * Returned when attempting mutations on EXPIRED or CHECKED_OUT carts. HTTP 409.
 */
export class CartNotOpenError extends AppError {
  constructor(cartId: string, currentStatus: string) {
    super(
      `Cart '${cartId}' is not open (current status: ${currentStatus})`,
      409,
      'CART_NOT_OPEN',
    );
  }
}

/** Request input failed validation. HTTP 400. */
export class ValidationError extends AppError {
  constructor(message: string) {
    super(message, 400, 'VALIDATION_ERROR');
  }
}

/**
 * Thrown by SalesforceCartClient when a contextId is unknown or its TTL has
 * elapsed. CartService catches this and re-throws as CartExpiredError so callers
 * always deal with domain errors. HTTP 410.
 */
export class SalesforceContextExpiredError extends AppError {
  constructor(contextId: string) {
    super(
      `Salesforce context '${contextId}' has expired or does not exist`,
      410,
      'SF_CONTEXT_EXPIRED',
    );
  }
}
