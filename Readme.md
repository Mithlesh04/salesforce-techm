# Telecom Cart Experience API

A thin Experience API that powers a telecom shopping cart on top of Salesforce's
non-persistent cart context. Built with **TypeScript**, **Node 20**, and **Express**.

---

## Prerequisites

| Tool | Version |
|------|---------|
| Node.js | 20 or later |
| npm | 9 or later |

---

## Setup

```bash
npm install
```

---

## Commands

| Command | Description |
|---------|-------------|
| `npm run dev` | Start with ts-node (no build step, hot for development) |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm start` | Run the compiled output from `dist/` |
| `npm test` | Run all tests with coverage report |
| `npm run test:watch` | Watch mode for TDD |
| `npm run lint` | Type-check only (no emit) |

**Environment variables:**

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3000` | TCP port the server listens on |

```bash
# Example: run on port 8080
PORT=8080 npm run dev
```

---

## Interactive API Docs (Swagger UI)

Start the server (`npm run dev`), then open:

| URL | Purpose |
|-----|---------|
| **`http://localhost:3000/api-docs`** | Swagger UI — browse and **try every endpoint** in the browser |
| `http://localhost:3000/api-docs.json` | Raw OpenAPI 3.0 JSON — import into Postman / Insomnia |

The Swagger UI lets you fill in request bodies and fire real HTTP requests against the running server with zero extra tooling.

---

## API Quick Reference

| Method | Path | Description | Success |
|--------|------|-------------|---------|
| `GET` | `/health` | Health probe | 200 |
| `POST` | `/carts` | Create cart | 201 |
| `GET` | `/carts/:id` | Get cart | 200 |
| `POST` | `/carts/:id/items` | Add item | 201 |
| `PUT` | `/carts/:id/items/:itemId` | Update item quantity | 200 |
| `DELETE` | `/carts/:id/items/:itemId` | Remove item | 200 |
| `POST` | `/carts/:id/checkout` | Checkout → Order | 201 |
| `DELETE` | `/carts/:id` | Delete cart | 204 |

All responses use the envelope `{ success, data }` on success or
`{ success, error: { code, message } }` on failure.

See [SPEC-B-api.md](SPEC-B-api.md) for full request/response contracts and error codes.

---

## Architecture

```
HTTP Client
    │
    ▼
cartRoutes          ← input validation, response wrapping
    │
    ▼
CartService         ← business rules, state machine, expiry enforcement
    │                   └─ callSalesforce() wrapper translates SF errors
    ├──▶ SalesforceCartClient   ← test double; configurable 30-min context TTL
    └──▶ InMemoryStore          ← Map-backed; copy-on-read/write
```

See [SPEC-A-architecture.md](SPEC-A-architecture.md) for full layer definitions.

### Cart State Machine

```
createCart()
    │
    ▼
  OPEN ─── add/update/remove items, checkout
    │
    ├── TTL elapsed ──▶ EXPIRED      (terminal)
    └── checkout()  ──▶ CHECKED_OUT  (terminal)
```

---

## Key Design Decisions

### Experience API as source of truth

`InMemoryStore` is the canonical record of cart state. The `SalesforceCartClient`
is a write-through sidecar — mutations are pushed to it and its generated IDs are
used, but we do not read state back from it. This decouples the cart from the
Salesforce context lifecycle and makes expiry handling explicit and testable.

### Context expiry via two paths

1. **Proactive**: Before any operation, `CartService` compares `Date.now()` to
   the `expiresAt` timestamp stored on the cart record.
2. **Reactive**: The `callSalesforce()` wrapper catches `SalesforceContextExpiredError`
   thrown by the client, updates the store to `EXPIRED`, and re-throws as
   `CartExpiredError` (HTTP 410).

Both paths guarantee the store reflects the correct status before the error
surfaces to the HTTP layer.

### Prices in cents

All `unitPrice`, `totalPrice`, `subtotal`, and `total` values are integers
representing cents (e.g., `$49.99` = `4999`). Integer arithmetic is exact and
requires no external decimal library.

### `createApp()` factory for test isolation

The Express application is created via a factory function rather than a singleton.
Each test suite call to `createApp()` gets a fresh `InMemoryStore` and
`SalesforceCartClient`, eliminating shared state between tests without mocking.

### Typed error hierarchy

`AppError` subclasses carry `statusCode` and `code`. The `errorHandler` middleware
maps them directly to HTTP responses — no switch statements in route handlers.
Adding a new error type is a single-file change in `src/errors/AppError.ts`.

---

## Tradeoffs

| Choice | Alternative | Reason |
|--------|-------------|--------|
| In-memory store | Redis / PostgreSQL | Spec constraint; zero-dependency simplicity |
| `createApp()` factory | Singleton + `store.clear()` in tests | Proper isolation without shared mutation |
| Supertest integration tests for routes | Pure mocked unit tests | Routes are thin; integration tests give more confidence at low cost |
| Cents as plain integers | `Decimal.js` | No dependency needed for this domain |
| `ts-node` for dev | Pre-compiled watch | Simpler setup; no `tsc --watch` process to manage |

---

## Known Gaps

1. **Cart renewal** — No endpoint to refresh an expired Salesforce context.
   A production implementation would need `POST /carts/:id/renew` that calls a
   Salesforce context refresh API and updates `expiresAt`.

2. **Persistence** — The in-memory store is wiped on restart. Production would
   use Redis with TTL-based eviction aligned to the Salesforce context lifetime.

3. **Authentication / Authorization** — No auth middleware is present. All routes
   would be protected by an API gateway (JWT / OAuth 2.0) in production.

4. **Concurrency safety** — The Map store has no locking. Concurrent mutations
   to the same cart could cause a lost-update anomaly. Redis atomic operations
   or a database with row-level locking would be required at scale.

5. **Cart listing** — No `GET /carts?customerId=...` index endpoint. A customer
   index would require an additional Map keyed by `customerId` in the store.

6. **Order retrieval** — Orders are persisted in the store (`InMemoryStore.saveOrder`)
   but there is no `GET /orders/:orderId` endpoint in this slice.

