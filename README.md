# Multi-Vendor Marketplace Backend

A Node.js and Express REST API foundation for a multi-vendor e-commerce marketplace. It provides authentication, seller onboarding, product and inventory management, order processing, payment foundations, shipping workflows, seller accounting, returns, and operational workers.

> **Project status:** Backend foundation under active development. This repository is not a production certification or a complete live marketplace deployment.

## Technology stack

- Node.js 22+
- Express 4
- PostgreSQL 16+
- Prisma ORM 6
- Redis 7
- Jest and Supertest
- Zod validation
- Argon2 password hashing

## Implemented capabilities

| Area | Current capability |
|---|---|
| Authentication | Registration, email verification, login, refresh, password reset |
| Authorization | Role-based access and seller/admin controls |
| Seller management | Seller onboarding and active-store controls |
| Catalog | Products, categories, inventory and product images |
| Commerce | Cart and order processing |
| Payments | Payment foundation and provider adapter contract |
| Shipping | Shipment and tracking foundation, carrier contract |
| Seller accounting | Commission and payout request foundations |
| Returns | Return, refund and order-expiry workflows |
| Email | Transactional outbox and background processing |
| Administration | Admin bootstrap, dashboard and finance foundations |

See `docs/` for operational and integration details.

## Important integration boundaries

This repository does not include live production payment, carrier, or seller payout provider integrations by default.

- Payment callbacks must be authenticated and verified before changing payment state.
- Payout timeouts require reconciliation; they must not be treated as confirmed failures.
- Seller ledger records are accounting records, not customer wallets or escrow.
- Ethiopia (ET) and ETB are the only transaction-enabled market in this baseline.
- Product image uploads use local development storage, not production object storage.
- Email delivery requires an external SMTP provider and secure configuration.

Do not enable real-money operations until provider eligibility, legal requirements, settlement flows, reconciliation, security controls, and end-to-end tests have been reviewed.

## Requirements

- Node.js 22 or newer
- npm 10 or newer
- PostgreSQL 16 or newer
- Redis 7 or newer

## Local development setup

### 1. Install dependencies

```powershell
npm ci
```

### 2. Configure environment variables

```powershell
Copy-Item .env.example .env
```

Edit `.env` for your local services. When PostgreSQL and Redis run directly on your computer rather than in Docker, configure the connection strings appropriately:

```dotenv
DATABASE_URL=postgresql://YOUR_DB_USER:YOUR_DB_PASSWORD@localhost:5432/YOUR_DB_NAME?schema=public
REDIS_URL=redis://localhost:6379
```

Replace the example values with your actual local database credentials. Generate a unique application secret. Never use the example placeholder in a real deployment.

### 3. Generate and validate Prisma

```powershell
npx prisma generate
npx prisma validate
```

### 4. Apply database migrations

```powershell
npx prisma migrate deploy
```

Seed system roles when required:

```powershell
npm run db:seed
```

### 5. Run tests

```powershell
npm test -- --runInBand
```

For coverage:

```powershell
npm run test:coverage
```

### 6. Start the API

```powershell
npm run dev
```

The default API port is `4000`. Configure `PORT` and the frontend origins in `.env` as needed.

## Useful commands

| Command | Purpose |
|---|---|
| `npm run dev` | Start development server |
| `npm start` | Start API server |
| `npm test -- --runInBand` | Run tests |
| `npm run test:coverage` | Generate test coverage |
| `npm run db:validate` | Validate Prisma schema |
| `npm run db:migrate:deploy` | Apply committed migrations |
| `npm run db:seed` | Seed system roles |
| `npm run admin:bootstrap` | Bootstrap the first administrator |
| `npm run emails:process` | Process pending email outbox messages |
| `npm run orders:expire` | Expire eligible pending orders |
| `npm run payouts:process` | Process eligible payout requests |

Worker commands should be scheduled and monitored deliberately. Do not run duplicate schedulers without understanding their concurrency and operational impact.

## Database safety

Use committed migrations:

```powershell
npx prisma migrate deploy
```

Do not use `prisma migrate reset` or delete database volumes against data that must be preserved. Back up important databases before applying schema changes.

## Documentation

- `docs/admin-bootstrap.md` — first administrator bootstrap
- `docs/background-workers-and-email.md` — worker operations and delivery semantics
- `docs/email-delivery.md` — email outbox configuration
- `docs/payout-provider-contract.md` — payout adapter contract
- `docs/provider-adapters-and-market-readiness.md` — payment, carrier, payout and market boundaries
- `docs/history/` — historical implementation and phase notes

## Security

Never commit `.env`, real credentials, private keys, SMTP passwords, signing secrets, or provider webhook secrets.

See `SECURITY.md` for security reporting guidance.

## License

No open-source license has been selected for this repository yet. Unless a license is added, do not assume that the code is licensed for reuse, redistribution, or commercial use.
