import express, { Application } from 'express';
import cors from 'cors';
import swaggerUi from 'swagger-ui-express';
import { SalesforceCartClient } from './clients/SalesforceCartClient';
import { InMemoryStore } from './store/InMemoryStore';
import { CartService } from './services/CartService';
import { createCartRouter } from './routes/cartRoutes';
import { errorHandler } from './middleware/errorHandler';
import { requestLogger } from './middleware/requestLogger';
import { swaggerSpec } from './swagger';

/**
 * Factory function that creates and configures the Express application.
 *
 * Returning a factory (rather than a singleton) allows tests to create a fresh
 * application instance with its own isolated store for each test case.
 */
export function createApp(): Application {
  const app = express();

  // ── Global middleware ───────────────────────────────────────────────────────
  app.use(cors());
  app.use(express.json());
  app.use(requestLogger);

  // ── Swagger UI (available at /api-docs) ─────────────────────────────────────
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
    customSiteTitle: 'Telecom Cart API Docs',
    swaggerOptions: { defaultModelsExpandDepth: 1, defaultModelExpandDepth: 2 },
  }));
  // Expose the raw OpenAPI JSON for tooling (Postman import, etc.)
  app.get('/api-docs.json', (_req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.send(swaggerSpec);
  });

  // ── Dependency wiring ───────────────────────────────────────────────────────
  const sfClient = new SalesforceCartClient();
  const store = new InMemoryStore();
  const cartService = new CartService(sfClient, store);

  // ── Routes ──────────────────────────────────────────────────────────────────
  app.use('/carts', createCartRouter(cartService));

  // Health check — useful for load balancer probes
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // ── 404 for unmatched routes (must be before errorHandler) ──────────────────
  app.use((_req, res) => {
    res.status(404).json({
      success: false,
      error: {
        code: 'NOT_FOUND',
        message: 'The requested resource does not exist',
      },
    });
  });

  // ── Error handling (must be registered last) ────────────────────────────────
  app.use(errorHandler);

  return app;
}
