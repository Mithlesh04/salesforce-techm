import { Request, Response, NextFunction } from 'express';

/**
 * Minimal request logger middleware.
 * Emits one log line per request after the response is sent:
 *
 *   [ISO-timestamp] METHOD /path STATUS DURATIONms
 */
export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const startMs = Date.now();

  res.on('finish', () => {
    const duration = Date.now() - startMs;
    console.log(
      `[${new Date().toISOString()}] ${req.method} ${req.originalUrl} ${res.statusCode} ${duration}ms`,
    );
  });

  next();
}
