# Phase 13 — Frontend Marketplace Application

This patch adds a separate `frontend/` React application. It does not modify the backend, Prisma schema, migrations, Docker Compose configuration, or backend dependencies.

## Implemented screens

### Public and customer
- Public product catalog with search and category filtering
- Product detail and add-to-cart
- Cart quantity updates/removal and checkout
- Customer registration, login, email verification, forgot/reset password
- Customer profile and seller application submission/status
- Order history and order detail
- Payment-attempt initiation UI (clearly reports that no provider is configured)
- Saved shipping addresses, order address attachment, shipment tracking links
- Item-level return request form

### Seller
- Store overview and initial store creation
- Product creation and archive
- Inventory adjustments with RESTOCK, ADJUSTMENT, and DAMAGE types
- Seller order listing and shipment creation/status updates
- Seller balance and payout request history
- Payout request form using an opaque provider beneficiary reference

### Admin
- Platform overview and paid-sales summary by currency
- Seller application approval/rejection
- Order and payment-attempt oversight
- Return review, receipt confirmation, and externally verified refund recording
- Exceptional refund review
- Commission rule creation and payout request approval/rejection
- Product category creation

## Stack

- React 19 + Vite
- JavaScript
- Tailwind CSS 3
- Redux Toolkit for in-memory authentication state
- TanStack Query for server state and cache invalidation
- React Router for navigation and role-gated routes
- React Hook Form + Zod for authentication forms
- Lucide icons

The initial UI primitives are locally implemented Tailwind components following shadcn/ui conventions. This patch does not run the shadcn CLI or import a prebuilt shadcn component library; individual shadcn components can be introduced as the UI matures.

## Setup (Windows PowerShell)

From the backend project root:

```powershell
Set-Location "F:\fullstack code\marketplace-backend-foundation\frontend"

if (-not (Test-Path .env)) {
  Copy-Item .env.example .env
}

npm install
npm run dev
```

Vite listens on `http://localhost:5173` and the default API base is `http://localhost:4000/api/v1`.

If the API is hosted elsewhere, edit `frontend/.env` and set `VITE_API_URL` to the full API base ending in `/api/v1`.

The backend's `CORS_ORIGINS` must include the exact frontend origin, for example:

```dotenv
CORS_ORIGINS=http://localhost:5173
```

Do not overwrite the backend `.env`; update only the existing `CORS_ORIGINS` value if required. Restart the API after changing backend environment configuration.

## Build and lint

```powershell
npm run build
npm run lint
```

The frontend patch was syntax-checked in the build environment. Dependencies were not installed there, so Vite production build and ESLint have not been executed. Run both commands locally and report any errors before accepting Phase 13.

## Authentication design

- Access tokens are held only in application memory (Redux is not persisted to localStorage).
- Refresh tokens remain in the backend's HttpOnly cookie.
- On page reload, the app calls `/auth/refresh` to restore the session.
- Authenticated API requests use the in-memory bearer token and retry once after a 401 by refreshing the session.
- The backend cookie is `SameSite=Strict`; use a same-site frontend/API deployment arrangement. Configure exact CORS origins and HTTPS for production.

## Important backend constraints reflected in the UI

- No payment provider is connected. Starting a payment attempt is not proof of payment and the backend currently returns provider-unavailable when no adapter exists.
- Admin payout approval is not a bank transfer. There is no payout provider integration.
- Refund recording requires an externally verified provider refund reference; the UI does not initiate a refund.
- Commission rates are not assumed. Admins must explicitly configure a currency-specific policy.
- Amounts are displayed with their currency codes; currencies are never added together.
- Product images must already be hosted at HTTPS URLs. Upload/storage integration is not implemented.
- Customer return eligibility is enforced by the backend. The UI cannot override the configured delivery and return-window rules.

## Current UI gaps (not represented as implemented)

- No real payment checkout, payout transfer, or refund transfer provider
- No product image upload, rich product editor, or full category editor
- No admin seller suspension/reactivation screen
- No address edit/delete controls yet (addresses can be created and listed)
- No automated frontend test suite or end-to-end browser tests in this first frontend increment
- No production deployment, monitoring, CSP tuning, or accessibility audit

## Operational note

The backend source archive used to build this patch contained `.env#`. This file is intentionally not included here. If it contains active credentials, rotate the affected database credentials and application signing secret. Keep `.env` and `.env#` out of source archives.
