# SPEC-A: Architecture and Abstractions

> This document is written for Claude Code as a direct implementation guide.
> It describes the system layers, abstractions, data flow, and key design decisions
> for the Telecom Cart Experience API.

---

## System Context

```
HTTP Client (telecom front-end / BFF)
          │  REST/JSON
          ▼
  ┌──────────────────────────────┐
  │   Experience API (this app)  │
  │  ┌───────────┐  ┌─────────┐  │
  │  │cartRoutes │  │ health  │  │
  │  └─────┬─────┘  └─────────┘  │
  │        │                     │
  │  ┌─────▼──────────────────┐  │
  │  │     CartService         │  │
  │  └──────┬──────────┬───────┘  │
  │         │          │          │
  │  ┌──────▼──┐  ┌────▼──────┐  │
  │  │   SF    │  │ InMemory  │  │
  │  │ Client  │  │   Store   │  │
  │  └─────────┘  └───────────┘  │
  └──────────────────────────────┘
```

The Experience API is the sole source of truth for cart state. The Salesforce
client is a write-through sidecar: we push mutations to it and use its generated
IDs, but we do not read state back from it (except the initial context metadata).

---

## Layer Definitions

### 1. HTTP Layer — `src/routes/cartRoutes.ts`

- Single Express `Router` created via `createCartRouter(cartService)` factory.
- Responsibilities: parse request body, validate input shape, call service, wrap result.
- **No business logic** lives here. If it needs domain knowledge to validate, it doesn't belong.
- All errors propagate via `next(err)` to the error-handler middleware.
- Response envelope: `{ success: true, data: T }` or `{ success: false, error: { code, message } }`.

### 2. Service Layer — `src/services/CartService.ts`

- `CartService` owns all business rules:
  - Cart state machine enforcement (OPEN → EXPIRED | CHECKED_OUT)
  - Proactive expiry detection (compare `Date.now()` to stored `expiresAt`)
  - Reactive expiry handling (catch `SalesforceContextExpiredError`, sync status)
  - Subtotal calculation (sum of `unitPrice × quantity` for all items)
- Coordinates writes between `SalesforceCartClient` and `InMemoryStore`.
- Throws typed `AppError` subclasses; never returns raw error strings.
- All public methods are `async` to allow future I/O substitution.

### 3. Salesforce Client — `src/clients/SalesforceCartClient.ts`

- **Test double** — no real HTTP calls, no Salesforce SDK.
- Maintains two internal Maps: `contexts` and `carts`, keyed by `contextId`.
- Enforces context TTL on every operation via `validateContext()`.
- Context TTL is injected via constructor (`contextTtlMs`) for test control.
- Context is **consumed** (deleted) on checkout — subsequent calls correctly fail.
- Returns `SFCart` copies to prevent external mutation of internal state.

### 4. Store — `src/store/InMemoryStore.ts`

- Simple `Map<string, Cart>` and `Map<string, Order>`.
- **Copy-on-read and copy-on-write**: all reads/writes return/store shallow copies
  of the record plus mapped copies of the `items` array. Prevents accidental mutation.
- No business logic. No expiry enforcement. Pure data access.

### 5. Error Hierarchy — `src/errors/AppError.ts`

```
AppError (base)
  ├── CartNotFoundError       (404, CART_NOT_FOUND)
  ├── CartItemNotFoundError   (404, ITEM_NOT_FOUND)
  ├── CartExpiredError        (410, CART_EXPIRED)
  ├── CartNotOpenError        (409, CART_NOT_OPEN)
  ├── ValidationError         (400, VALIDATION_ERROR)
  └── SalesforceContextExpiredError (410, SF_CONTEXT_EXPIRED)
```

`Object.setPrototypeOf(this, new.target.prototype)` is set in the base class so
that `instanceof` checks work correctly in TypeScript when extending `Error`.

### 6. Middleware — `src/middleware/`

- **`errorHandler`**: Catches all errors from route handlers. Maps `AppError` subclasses
  to their status code; masks unexpected errors as 500 `INTERNAL_ERROR`.
- **`requestLogger`**: Logs method, path, status, and duration on `res.finish`.

---

## Key Abstractions

### Cart State Machine

```
                  createCart()
                      │
                      ▼
              ┌──── OPEN ────┐
              │   (mutable)  │
              │              │
    time > expiresAt    checkout()
              │              │
              ▼              ▼
           EXPIRED      CHECKED_OUT
          (terminal)    (terminal)
```

- Only `OPEN` carts can be mutated (items added/updated/removed, checkout called).
- `requireOpenCart()` in the service enforces this gate.
- Once a cart reaches a terminal state it is **read-only**; no recovery or renewal
  is in scope for this slice.

### Context Expiry — Two Detection Paths

**Path A — Proactive** (no Salesforce call needed):
```
CartService.checkAndUpdateExpiry(cart)
  → if cart.status === 'OPEN' && Date.now() > new Date(cart.expiresAt)
  → store.saveCart({ ...cart, status: 'EXPIRED' })
  → throw CartExpiredError
```

**Path B — Reactive** (discovered during a Salesforce call):
```
CartService.callSalesforce(fn, cart)
  → catch SalesforceContextExpiredError
  → store.saveCart({ ...cart, status: 'EXPIRED' })
  → throw CartExpiredError
```

Both paths guarantee the store reflects `EXPIRED` before the error surfaces to the caller.

### Price Model

All prices are **integers in cents** (e.g., `$49.99` → `4999`).
Subtotal: `items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0)`.
No external decimal library is required; integer arithmetic is exact.

### ID Strategy

| Entity | Prefix | Generator |
|--------|--------|-----------|
| Cart | _(none, UUID)_ | `uuid.v4()` |
| SF Context | `sf-ctx-` | `uuid.v4()` suffix |
| SF Item | `sf-item-` | `uuid.v4()` suffix |
| SF Order | `sf-order-` | `uuid.v4()` suffix |

SF-generated item IDs become the canonical `CartItem.id` in our store, creating
a traceable link from domain entity to the Salesforce representation.

---

## File Structure

```
src/
  clients/
    SalesforceCartClient.ts   # SF test double with context TTL enforcement
  errors/
    AppError.ts               # Typed error hierarchy
  middleware/
    errorHandler.ts           # Maps AppError → JSON; masks unexpected errors
    requestLogger.ts          # Per-request method/path/status/duration log
  models/
    types.ts                  # All shared interfaces and type aliases
  routes/
    cartRoutes.ts             # Express Router factory; input validation only
  services/
    CartService.ts            # Business logic, state machine, expiry handling
  store/
    InMemoryStore.ts          # Map-backed data store; copy-on-read/write
  app.ts                      # Express app factory (dependency wiring)
  server.ts                   # Entry point; binds to PORT

tests/
  SalesforceCartClient.test.ts
  CartService.test.ts
  cartRoutes.test.ts          # HTTP integration tests via supertest
```

---

## Design Decisions

| Decision | Rationale |
|----------|-----------|
| Experience API owns cart state | Decouples from SF context lifecycle; enables richer status tracking and auditing without re-querying Salesforce |
| `createApp()` factory pattern | Tests can create isolated app instances with fresh stores; prevents test bleed |
| Prices in cents (integers) | Eliminates floating-point rounding errors; no external library needed |
| Copy-on-read/write in store | Prevents callers from accidentally mutating stored records through shared references |
| Typed error hierarchy | `errorHandler` maps errors without a switch statement; adding a new error type is a single-file change |
| Configurable SF TTL via constructor | Tests exercise expiry paths with 1 ms TTL; production uses 30 min default |
| `callSalesforce()` wrapper | Single place to translate `SalesforceContextExpiredError` → `CartExpiredError` and sync store |
| No real Salesforce SDK | Constraint; test double is realistic enough to validate the integration contract |
