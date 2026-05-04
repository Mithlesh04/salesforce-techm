# SPEC-B: API Endpoint Contracts

> This document is written for Claude Code as a direct implementation guide.
> It defines all HTTP endpoint contracts: paths, methods, request bodies,
> response shapes, and error codes for the Telecom Cart Experience API.

---

## Conventions

### Base URL
```
http://localhost:{PORT}
```
Default `PORT` is `3000`. Override via the `PORT` environment variable.

### Response Envelope

Every response (success or error) uses the same top-level wrapper:

**Success:**
```json
{
  "success": true,
  "data": { }
}
```

**Error:**
```json
{
  "success": false,
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable description"
  }
}
```

### Price Representation

All monetary values (`unitPrice`, `totalPrice`, `subtotal`, `total`) are **integers
representing cents**. `$49.99` is transmitted as `4999`.

### Date/Time

All timestamps are **ISO 8601 strings** (e.g., `"2026-05-04T10:00:00.000Z"`).

---

## Shared Types

### Cart Object

```json
{
  "id": "uuid",
  "contextId": "sf-ctx-<uuid>",
  "customerId": "string",
  "status": "OPEN | EXPIRED | CHECKED_OUT",
  "items": [ <CartItem> ],
  "subtotal": 0,
  "createdAt": "ISO 8601",
  "updatedAt": "ISO 8601",
  "expiresAt": "ISO 8601"
}
```

### CartItem Object

```json
{
  "id": "sf-item-<uuid>",
  "productId": "string",
  "productType": "PLAN | ADDON | DEVICE | SIM",
  "name": "string",
  "quantity": 1,
  "unitPrice": 4999,
  "totalPrice": 4999
}
```

### Order Object

```json
{
  "orderId": "sf-order-<uuid>",
  "cartId": "uuid",
  "customerId": "string",
  "items": [ <CartItem> ],
  "total": 4999,
  "status": "CONFIRMED",
  "createdAt": "ISO 8601"
}
```

---

## Endpoints

---

### Health Check

```
GET /health
```

Used for load balancer probes. No auth required.

**Response `200`:**
```json
{ "status": "ok", "timestamp": "2026-05-04T10:00:00.000Z" }
```

---

### Create Cart

```
POST /carts
Content-Type: application/json
```

Establishes a new Salesforce cart context and returns the associated cart record.

**Request body:**
```json
{ "customerId": "cust-001" }
```

| Field | Type | Required | Validation |
|-------|------|----------|------------|
| `customerId` | string | ✅ | non-empty after trim |

**Response `201`:** Cart object with `status: "OPEN"`, empty `items`, and `subtotal: 0`.

**Errors:**

| HTTP | Code | Condition |
|------|------|-----------|
| 400 | `VALIDATION_ERROR` | `customerId` missing or blank |

---

### Get Cart

```
GET /carts/:cartId
```

Returns the current state of the cart. If the cart's TTL has elapsed and it is
still recorded as OPEN, the status is updated to EXPIRED before responding.

**Response `200`:** Cart object.

**Errors:**

| HTTP | Code | Condition |
|------|------|-----------|
| 404 | `CART_NOT_FOUND` | `cartId` not in store |
| 410 | `CART_EXPIRED` | Cart TTL has elapsed |

---

### Add Item

```
POST /carts/:cartId/items
Content-Type: application/json
```

Adds a telecom product to an open cart. The Salesforce context generates the
item ID, which becomes the canonical `CartItem.id`.

**Request body:**
```json
{
  "productId": "plan-unlimited-5g",
  "productType": "PLAN",
  "name": "Unlimited 5G Plan",
  "quantity": 1,
  "unitPrice": 4999
}
```

| Field | Type | Required | Validation |
|-------|------|----------|------------|
| `productId` | string | ✅ | non-empty |
| `productType` | enum | ✅ | `PLAN \| ADDON \| DEVICE \| SIM` |
| `name` | string | ✅ | non-empty |
| `quantity` | integer | ✅ | ≥ 1 |
| `unitPrice` | integer | ✅ | ≥ 0 (cents) |

**Response `201`:** Updated Cart object with new item appended and subtotal recalculated.

**Errors:**

| HTTP | Code | Condition |
|------|------|-----------|
| 400 | `VALIDATION_ERROR` | Any field invalid |
| 404 | `CART_NOT_FOUND` | `cartId` not in store |
| 409 | `CART_NOT_OPEN` | Cart is not in OPEN state |
| 410 | `CART_EXPIRED` | Cart TTL has elapsed |

---

### Update Item Quantity

```
PUT /carts/:cartId/items/:itemId
Content-Type: application/json
```

Replaces the quantity of an existing item and recalculates `totalPrice` and `subtotal`.

**Request body:**
```json
{ "quantity": 3 }
```

| Field | Type | Required | Validation |
|-------|------|----------|------------|
| `quantity` | integer | ✅ | ≥ 1 |

**Response `200`:** Updated Cart object.

**Errors:**

| HTTP | Code | Condition |
|------|------|-----------|
| 400 | `VALIDATION_ERROR` | `quantity` missing, not integer, or < 1 |
| 404 | `CART_NOT_FOUND` | `cartId` not in store |
| 404 | `ITEM_NOT_FOUND` | `itemId` not in cart |
| 409 | `CART_NOT_OPEN` | Cart is not in OPEN state |
| 410 | `CART_EXPIRED` | Cart TTL has elapsed |

---

### Remove Item

```
DELETE /carts/:cartId/items/:itemId
```

Removes an item from the cart and recalculates `subtotal`.

**Response `200`:** Updated Cart object (item removed, subtotal updated).

**Errors:**

| HTTP | Code | Condition |
|------|------|-----------|
| 404 | `CART_NOT_FOUND` | `cartId` not in store |
| 404 | `ITEM_NOT_FOUND` | `itemId` not in cart |
| 409 | `CART_NOT_OPEN` | Cart is not in OPEN state |
| 410 | `CART_EXPIRED` | Cart TTL has elapsed |

---

### Checkout

```
POST /carts/:cartId/checkout
```

Submits the cart to Salesforce for checkout. On success:
1. A confirmed order is created.
2. The cart status is set to `CHECKED_OUT` (terminal — further mutations rejected).
3. The Salesforce context is consumed (non-reusable).

**Response `201`:** Order object.

```json
{
  "success": true,
  "data": {
    "orderId": "sf-order-<uuid>",
    "cartId": "<cartId>",
    "customerId": "cust-001",
    "items": [ ... ],
    "total": 4999,
    "status": "CONFIRMED",
    "createdAt": "2026-05-04T10:00:00.000Z"
  }
}
```

**Errors:**

| HTTP | Code | Condition |
|------|------|-----------|
| 400 | `VALIDATION_ERROR` | Cart has no items |
| 404 | `CART_NOT_FOUND` | `cartId` not in store |
| 409 | `CART_NOT_OPEN` | Cart is CHECKED_OUT or EXPIRED |
| 410 | `CART_EXPIRED` | Cart TTL has elapsed |

---

### Delete Cart

```
DELETE /carts/:cartId
```

Permanently removes the cart record from the store.
Does not affect any Salesforce context (contexts expire on their own).

**Response `204`:** No content.

**Errors:**

| HTTP | Code | Condition |
|------|------|-----------|
| 404 | `CART_NOT_FOUND` | `cartId` not in store |

---

## Error Code Reference

| Code | HTTP Status | Description |
|------|-------------|-------------|
| `VALIDATION_ERROR` | 400 | Request body failed input validation |
| `CART_NOT_FOUND` | 404 | The specified cartId does not exist |
| `ITEM_NOT_FOUND` | 404 | The specified itemId is not in the cart |
| `CART_NOT_OPEN` | 409 | Operation requires OPEN status; cart is EXPIRED or CHECKED_OUT |
| `CART_EXPIRED` | 410 | Cart TTL (mirroring SF context TTL) has elapsed |
| `SF_CONTEXT_EXPIRED` | 410 | Salesforce context TTL elapsed (internal; surfaces as CART_EXPIRED to callers) |
| `INTERNAL_ERROR` | 500 | Unexpected server error; details are not leaked to the client |

---

## Example: Full Cart Lifecycle

```bash
# 1. Create cart
POST /carts  { "customerId": "cust-001" }
→ 201  { "id": "abc", "status": "OPEN", ... }

# 2. Add a plan
POST /carts/abc/items  { "productId": "plan-5g", "productType": "PLAN", "name": "5G Plan", "quantity": 1, "unitPrice": 4999 }
→ 201  { "items": [{ "id": "sf-item-xyz", ... }], "subtotal": 4999 }

# 3. Add a device
POST /carts/abc/items  { "productId": "device-iphone", "productType": "DEVICE", "name": "iPhone 15", "quantity": 1, "unitPrice": 99900 }
→ 201  { "items": [...], "subtotal": 104899 }

# 4. Update device quantity
PUT /carts/abc/items/sf-item-xyz  { "quantity": 2 }
→ 200  { "subtotal": 109898 }

# 5. Checkout
POST /carts/abc/checkout
→ 201  { "orderId": "sf-order-...", "status": "CONFIRMED", "total": 109898 }
```
