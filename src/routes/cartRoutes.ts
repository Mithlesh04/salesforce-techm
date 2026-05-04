import { Router, Request, Response, NextFunction } from 'express';
import { CartService } from '../services/CartService';
import { AddItemRequest, CreateCartRequest, UpdateItemRequest, ProductType } from '../models/types';
import { ValidationError } from '../errors/AppError';

/** Product types accepted by the API. */
const VALID_PRODUCT_TYPES: ProductType[] = ['PLAN', 'ADDON', 'DEVICE', 'SIM'];

/**
 * Creates and returns the Express Router for all /carts endpoints.
 *
 * Routes are thin: they validate request shape, delegate to CartService,
 * and wrap the result in the standard { success, data } envelope.
 * All errors are forwarded to the error-handler middleware via next(err).
 */
export function createCartRouter(cartService: CartService): Router {
  const router = Router();

  // ── POST /carts ─────────────────────────────────────────────────────────────
  // Create a new cart for a customer.
  router.post('/', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { customerId } = (req.body ?? {}) as CreateCartRequest;
      if (!customerId || typeof customerId !== 'string' || customerId.trim() === '') {
        throw new ValidationError('customerId is required and must be a non-empty string');
      }
      const cart = await cartService.createCart(customerId.trim());
      res.status(201).json({ success: true, data: cart });
    } catch (err) {
      next(err);
    }
  });

  // ── GET /carts/:cartId ──────────────────────────────────────────────────────
  // Retrieve a cart by ID.
  router.get('/:cartId', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const cart = await cartService.getCart(req.params.cartId);
      res.json({ success: true, data: cart });
    } catch (err) {
      next(err);
    }
  });

  // ── POST /carts/:cartId/items ───────────────────────────────────────────────
  // Add a product to the cart.
  router.post('/:cartId/items', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as AddItemRequest;
      validateAddItemRequest(body);
      const cart = await cartService.addItem(req.params.cartId, body);
      res.status(201).json({ success: true, data: cart });
    } catch (err) {
      next(err);
    }
  });

  // ── PUT /carts/:cartId/items/:itemId ────────────────────────────────────────
  // Update the quantity of an existing cart item.
  router.put(
    '/:cartId/items/:itemId',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = (req.body ?? {}) as UpdateItemRequest;
        if (
          body.quantity === undefined ||
          typeof body.quantity !== 'number' ||
          !Number.isInteger(body.quantity) ||
          body.quantity < 1
        ) {
          throw new ValidationError('quantity must be a positive integer');
        }
        const cart = await cartService.updateItem(req.params.cartId, req.params.itemId, body);
        res.json({ success: true, data: cart });
      } catch (err) {
        next(err);
      }
    },
  );

  // ── DELETE /carts/:cartId/items/:itemId ─────────────────────────────────────
  // Remove an item from the cart.
  router.delete(
    '/:cartId/items/:itemId',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const cart = await cartService.removeItem(req.params.cartId, req.params.itemId);
        res.json({ success: true, data: cart });
      } catch (err) {
        next(err);
      }
    },
  );

  // ── POST /carts/:cartId/checkout ────────────────────────────────────────────
  // Checkout the cart, producing a confirmed order.
  router.post(
    '/:cartId/checkout',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const order = await cartService.checkout(req.params.cartId);
        res.status(201).json({ success: true, data: order });
      } catch (err) {
        next(err);
      }
    },
  );

  // ── DELETE /carts/:cartId ───────────────────────────────────────────────────
  // Permanently delete a cart.
  router.delete('/:cartId', async (req: Request, res: Response, next: NextFunction) => {
    try {
      await cartService.deleteCart(req.params.cartId);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  return router;
}

// ── Input validation helpers ──────────────────────────────────────────────────

function validateAddItemRequest(body: AddItemRequest): void {
  if (!body.productId || typeof body.productId !== 'string' || body.productId.trim() === '') {
    throw new ValidationError('productId is required and must be a non-empty string');
  }
  if (!body.productType || !(VALID_PRODUCT_TYPES as string[]).includes(body.productType)) {
    throw new ValidationError(
      `productType must be one of: ${VALID_PRODUCT_TYPES.join(', ')}`,
    );
  }
  if (!body.name || typeof body.name !== 'string' || body.name.trim() === '') {
    throw new ValidationError('name is required and must be a non-empty string');
  }
  if (
    body.quantity === undefined ||
    typeof body.quantity !== 'number' ||
    !Number.isInteger(body.quantity) ||
    body.quantity < 1
  ) {
    throw new ValidationError('quantity must be a positive integer');
  }
  if (
    body.unitPrice === undefined ||
    typeof body.unitPrice !== 'number' ||
    !Number.isInteger(body.unitPrice) ||
    body.unitPrice < 0
  ) {
    throw new ValidationError('unitPrice must be a non-negative integer (cents)');
  }
}
