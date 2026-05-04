import { Request, Response, NextFunction } from 'express';
import { errorHandler } from '../src/middleware/errorHandler';
import { AppError, ValidationError, CartNotFoundError } from '../src/errors/AppError';

/**
 * Isolated unit tests for the errorHandler middleware.
 *
 * Uses lightweight mocks for req/res/next so the Express app stack is not needed.
 */

function makeMocks() {
  const res = {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  } as unknown as Response;
  const req = {} as Request;
  const next = jest.fn() as unknown as NextFunction;
  return { req, res, next };
}

describe('errorHandler', () => {
  beforeEach(() => {
    // Suppress console.error output during the unexpected-error test
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  // ── AppError subclasses ────────────────────────────────────────────────────

  it('maps a generic AppError to its statusCode and code', () => {
    const { req, res, next } = makeMocks();
    errorHandler(new AppError('custom error', 422, 'CUSTOM_CODE'), req, res, next);
    expect((res.status as jest.Mock).mock.calls[0][0]).toBe(422);
    expect((res.json as jest.Mock).mock.calls[0][0]).toEqual({
      success: false,
      error: { code: 'CUSTOM_CODE', message: 'custom error' },
    });
  });

  it('maps ValidationError to 400 VALIDATION_ERROR', () => {
    const { req, res, next } = makeMocks();
    errorHandler(new ValidationError('bad input'), req, res, next);
    expect((res.status as jest.Mock).mock.calls[0][0]).toBe(400);
    expect((res.json as jest.Mock).mock.calls[0][0].error.code).toBe('VALIDATION_ERROR');
  });

  it('maps CartNotFoundError to 404 CART_NOT_FOUND', () => {
    const { req, res, next } = makeMocks();
    errorHandler(new CartNotFoundError('cart-123'), req, res, next);
    expect((res.status as jest.Mock).mock.calls[0][0]).toBe(404);
    expect((res.json as jest.Mock).mock.calls[0][0].error.code).toBe('CART_NOT_FOUND');
  });

  // ── express.json() parse failures ─────────────────────────────────────────

  it('maps a body-parser SyntaxError (status 400, entity.parse.failed) to 400 INVALID_JSON', () => {
    const { req, res, next } = makeMocks();
    const parseErr = Object.assign(new SyntaxError('Unexpected token'), {
      status: 400,
      type: 'entity.parse.failed',
    });
    errorHandler(parseErr, req, res, next);
    expect((res.status as jest.Mock).mock.calls[0][0]).toBe(400);
    expect((res.json as jest.Mock).mock.calls[0][0]).toEqual({
      success: false,
      error: { code: 'INVALID_JSON', message: 'Request body must be valid JSON' },
    });
  });

  it('does NOT treat a plain 400 SyntaxError without type as INVALID_JSON', () => {
    const { req, res, next } = makeMocks();
    // A SyntaxError with status 400 but wrong/missing type should still be a 500
    const plainSyntaxErr = Object.assign(new SyntaxError('something else'), { status: 400 });
    errorHandler(plainSyntaxErr, req, res, next);
    expect((res.status as jest.Mock).mock.calls[0][0]).toBe(500);
    expect((res.json as jest.Mock).mock.calls[0][0].error.code).toBe('INTERNAL_ERROR');
  });

  // ── Unexpected errors ──────────────────────────────────────────────────────

  it('returns 500 INTERNAL_ERROR for unexpected errors and logs them', () => {
    const { req, res, next } = makeMocks();
    const boom = new Error('database exploded');
    errorHandler(boom, req, res, next);
    expect((res.status as jest.Mock).mock.calls[0][0]).toBe(500);
    expect((res.json as jest.Mock).mock.calls[0][0]).toEqual({
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred. Please try again later.',
      },
    });
    // Must not leak the real error message
    expect((res.json as jest.Mock).mock.calls[0][0].error.message).not.toContain('database exploded');
    // Real error must be logged
    expect(console.error).toHaveBeenCalledWith('[Unhandled Error]', boom);
  });
});
