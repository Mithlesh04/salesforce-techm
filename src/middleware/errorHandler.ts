import { Request, Response, NextFunction } from 'express';
import { AppError } from '../errors/AppError';

/**
 * Central Express error-handling middleware.
 *
 * Catches every error forwarded via next(err) from route handlers and returns
 * a consistent JSON envelope:
 *
 *   { success: false, error: { code, message } }
 *
 * Priority order:
 *  1. express.json() body-parse failures (SyntaxError with status 400) → 400 INVALID_JSON
 *  2. Known AppError subclasses → their own statusCode and code
 *  3. Everything else → 500 INTERNAL_ERROR (internals are never leaked)
 */
// Express requires the 4-argument signature to treat this as an error handler.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  // express.json() surfaces malformed JSON as a SyntaxError with status 400
  const asAny = err as { status?: number; type?: string };
  if (asAny.status === 400 && asAny.type === 'entity.parse.failed') {
    res.status(400).json({
      success: false,
      error: {
        code: 'INVALID_JSON',
        message: 'Request body must be valid JSON',
      },
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
      },
    });
    return;
  }

  // Unexpected / unhandled errors — log the real error but return a safe message
  console.error('[Unhandled Error]', err);
  res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred. Please try again later.',
    },
  });
}
