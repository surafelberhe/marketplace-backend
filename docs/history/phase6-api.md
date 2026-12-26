# Phase 6 — Product Catalog and Inventory API

All endpoints are prefixed with `/api/v1`. Authenticated seller endpoints require a valid access token, the `SELLER` role, an `ACTIVE` seller profile, and an `ACTIVE` store. A store's product ownership is derived from the authenticated user's seller profile; clients never submit `storeId`.

## Public catalog

| Method | Path | Purpose |
|---|---|---|
| GET | `/catalog/categories` | List active categories |
| GET | `/catalog/products` | Paginated active product catalog |
| GET | `/catalog/products/:productId` | Read one active product |

Catalog query parameters: `page` (default 1), `limit` (default 20, max 100), `search` (max 100 chars), and `categoryId` (UUID).

## Seller product management

| Method | Path | Purpose |
|---|---|---|
| GET | `/seller/categories` | List active categories for product forms |
| GET | `/seller/products` | List products in the authenticated seller's store |
| POST | `/seller/products` | Create a draft product and its inventory record |
| GET | `/seller/products/:productId` | Read an owned product |
| PATCH | `/seller/products/:productId` | Update an owned product |
| DELETE | `/seller/products/:productId` | Archive an owned product (soft delete) |
| GET | `/seller/products/:productId/inventory` | Read stock |
| POST | `/seller/products/:productId/inventory/adjustments` | Apply an audited stock adjustment |
| GET | `/seller/products/:productId/inventory/movements` | Read stock movement history |

Product create example:

```json
{
  "name": "Coffee Beans",
  "description": "Locally roasted coffee",
  "sku": "COFFEE-001",
  "price": "125.50",
  "currencyCode": "ETB",
  "categoryId": null,
  "initialStock": 20,
  "images": [
    { "url": "https://cdn.example.com/coffee.jpg", "altText": "Coffee beans" }
  ]
}
```

Prices are decimal strings, not JSON floating-point numbers. Currency is explicit per product; `ETB` is only an example. Product images must be HTTPS URLs already uploaded to a trusted image host. This phase does not implement Cloudinary upload or deletion.

Inventory adjustment example:

```json
{
  "quantityDelta": 15,
  "type": "RESTOCK",
  "note": "Supplier delivery received"
}
```

`RESTOCK` requires a positive delta; `DAMAGE` requires a negative delta; `ADJUSTMENT` permits either sign. Adjustments cannot reduce on-hand stock below reserved stock. Every successful adjustment writes an immutable movement record in the same database transaction. A version-based compare-and-swap rejects stale concurrent updates with `409 INVENTORY_CONFLICT`.

## Admin category creation

| Method | Path | Purpose |
|---|---|---|
| POST | `/admin/categories` | Create a category; requires `ADMIN` |

Example body:

```json
{
  "name": "Coffee",
  "description": "Coffee and related products"
}
```

## Important behavior

- New products default to `DRAFT`; sellers explicitly set `status: "ACTIVE"` to publish.
- Product identifiers are UUIDs.
- SKU and slug uniqueness are scoped to a store.
- Product archive is a soft status change; no hard-delete endpoint is exposed.
- Inventory starts with `onHand`, `reserved = 0`, and `available = onHand - reserved`.
- The database enforces non-negative stock and `reserved <= onHand`.
- Inventory reservation/checkout is intentionally deferred to the order phase.
- The API returns `available` stock publicly, not internal reserved counts.
- Product image URL upload lifecycle and Cloudinary integration are not included in this phase.
