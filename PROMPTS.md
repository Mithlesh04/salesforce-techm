# PROMPTS.md — Claude Code Interaction Log

This file documents the exact prompts given to Claude Code to produce the
architecture specs and implementation, plus notes on what was accepted or edited.

---

## Prompt 1 — Generate Architecture Spec (SPEC-A)

> **Role:** Senior Backend Developer
>
> I need to design a thin **Experience API** in TypeScript / Node 20 that powers
> a telecom shopping cart on top of Salesforce's non-persistent cart context.
>
> **Constraints:**
> - TypeScript strict mode, Express + cors
> - No real Salesforce calls — implement a `SalesforceCartClient` test double that
>   simulates context creation, item operations, and checkout with a configurable
>   context TTL (default 30 min)
> - No database — in-memory Map-based store
> - Cart state machine: `OPEN → EXPIRED` (TTL elapsed) or `OPEN → CHECKED_OUT`
> - Telecom domain: product types are `PLAN | ADDON | DEVICE | SIM`
> - Prices in cents (integers) to avoid floating-point errors
> - Typed error hierarchy with HTTP status codes
> - Consistent JSON response envelope: `{ success, data }` / `{ success, error: { code, message } }`
>
> **Task:** Produce `SPEC-A-architecture.md` — a document written for Claude Code
> to read directly. Include:
> - System layers and their responsibilities
> - The cart state machine diagram
> - Context expiry: two detection paths (proactive + reactive)
> - Key design decisions with rationale table

**Accepted with minor edits:**
- Added the `SF_CONTEXT_EXPIRED` entry to the error hierarchy table (original output
  had it in the client but not called out explicitly in the spec).
- Moved the "ID Strategy" table into the spec for traceability between SF IDs and
  domain entity IDs.

---

## Prompt 2 — Generate API Contracts Spec (SPEC-B)

> Using the architecture in SPEC-A, produce `SPEC-B-api.md`.
>
> Include for every endpoint:
> - Method and path
> - Full request body with field validation rules (type, required, constraints)
> - Full response shape (success and all error cases)
> - HTTP status code for each error variant
> - A shared Error Code Reference table at the bottom
> - An end-to-end Example section showing a complete cart lifecycle
>
> Endpoints needed:
> - `GET /health`
> - `POST /carts`
> - `GET /carts/:cartId`
> - `POST /carts/:cartId/items`
> - `PUT /carts/:cartId/items/:itemId`
> - `DELETE /carts/:cartId/items/:itemId`
> - `POST /carts/:cartId/checkout`
> - `DELETE /carts/:cartId`

**Accepted as-is.**

---

## Prompt 3 — Full Implementation

> Read SPEC-A-architecture.md and SPEC-B-api.md, then implement the full project.
>
> **Project structure to create:**
> ```
> src/
>   clients/SalesforceCartClient.ts   ← test double; contextTtlMs in constructor
>   errors/AppError.ts                ← typed error hierarchy
>   middleware/errorHandler.ts
>   middleware/requestLogger.ts
>   models/types.ts                   ← all shared interfaces
>   routes/cartRoutes.ts              ← createCartRouter(service) factory
>   services/CartService.ts           ← business logic + callSalesforce() wrapper
>   store/InMemoryStore.ts            ← copy-on-read/write Maps
>   app.ts                            ← createApp() factory for test isolation
>   server.ts                         ← entry point
>
> tests/
>   SalesforceCartClient.test.ts
>   CartService.test.ts
>   cartRoutes.test.ts                ← supertest integration tests
> ```
>
> **Critical requirements:**
> - `SalesforceCartClient`: `contextTtlMs` constructor param; `validateContext()` throws
>   `SalesforceContextExpiredError`; context deleted on checkout; `getContextTtl()` helper
> - `CartService.callSalesforce()`: generic wrapper catches `SalesforceContextExpiredError`,
>   updates store to `EXPIRED`, re-throws as `CartExpiredError`
> - `CartService.checkout()`: throw `ValidationError` if cart has no items
> - `createApp()`: returns a fresh Express instance (fresh store) for test isolation
> - Tests: cover happy path, expiry, not-found, status conflicts for every operation
> - All `InMemoryStore` reads/writes must copy items array to prevent mutation bugs

**Accepted with edits:**
- Added `getContextTtl()` to `SalesforceCartClient` — not in the original output but
  useful for test assertions and diagnostics.
- Added `requestLogger` middleware — original output omitted it; added for observability.
- Added integer check (`Number.isInteger`) to `quantity` and `unitPrice` validation in
  route handler — original only checked `typeof === 'number'`.
- Moved empty-cart validation to `CartService.checkout()` (from the route) since it is
  a business rule, not a request-shape rule.

---

## Prompt 4 — README

> Write the project `README.md`. Include:
> - Prerequisites
> - Setup command
> - `dev`, `build`, `start`, `test` commands with examples
> - API quick-reference table
> - Short architecture summary (3–5 lines + ASCII diagram)
> - Key design decisions table
> - Tradeoffs table
> - Known Gaps section (at least 4 items)

**Accepted as-is.**

---

## Summary of Acceptance / Edits

| Area | Decision |
|------|----------|
| `getContextTtl()` on SF client | Added — useful for test introspection |
| `requestLogger` middleware | Added — production observability baseline |
| `Number.isInteger()` checks | Strengthened validation beyond `typeof` |
| Empty-cart check location | Moved from route to service (business rule) |
| `SF_CONTEXT_EXPIRED` in spec | Added to error hierarchy table explicitly |
| ID strategy table | Added to SPEC-A for ID traceability |
