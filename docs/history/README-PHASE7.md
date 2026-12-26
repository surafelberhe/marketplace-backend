# Multi-Vendor Marketplace — Backend Foundation

Phase 3 foundation for the marketplace project. This repository contains the initial Express API, PostgreSQL/Prisma setup, Redis connection, Docker development environment, and baseline tests.

## Requirements

- Node.js 22+
- npm 10+
- Docker Desktop or Docker Engine with Compose
- Git

## 1. Configure environment

```bash
cp .env.example .env
```

Use a unique `APP_SECRET` of at least 32 characters outside disposable local development. Never commit `.env`.

## 2. Start infrastructure and API

Phase 4 adds Argon2, JWT, and cookie-parser dependencies. If you already created the Compose `api_node_modules` volume during Phase 3, refresh that volume before starting the updated API:

```bash
docker compose build api
docker compose run --rm --no-deps api npm install
docker compose up
```

For a clean first-time setup, `docker compose up --build` is sufficient. Do not use `docker compose down -v` unless you intentionally want to delete the PostgreSQL and Redis data volumes.

For running tests on the host instead of in Docker:

```bash
npm install
npx prisma generate
npm test
```

Compose starts PostgreSQL and Redis, waits for their health checks, applies committed Prisma migrations, and starts the API.

API base URL: `http://localhost:4000`

Liveness: `http://localhost:4000/api/v1/health/live`

Readiness: `http://localhost:4000/api/v1/health/ready`

The readiness endpoint checks PostgreSQL and Redis. Liveness only indicates that the Node process can respond.

## 3. Run locally without Dockerizing the API

Start PostgreSQL and Redis first, then:

```bash
npm install
npx prisma generate
npx prisma migrate deploy
npm run dev
```

When running Node on the host, `.env.example` uses `localhost`. Inside Compose, the API service uses Docker service DNS names (`postgres` and `redis`).

## 4. Tests

The current baseline tests exercise API metadata, liveness, request IDs, and standardized 404 handling. They do not require a running database because they do not call readiness.

```bash
npm test
npm run test:coverage
```

## 5. Database commands

Create a new migration during development:

```bash
npx prisma migrate dev --name descriptive_change
```

Apply committed migrations in deployment:

```bash
npx prisma migrate deploy
```

Validate the schema:

```bash
npm run db:validate
```

Open Prisma Studio:

```bash
npm run db:studio
```

## 6. API conventions

- Versioned routes live under `/api/v1`.
- JSON request bodies are limited to 1 MB by default.
- Responses use a consistent `success`, `message`, `data`/`code`, and `requestId` structure.
- `x-request-id` is accepted only when it matches a conservative character and length allowlist; otherwise the server generates one.
- Errors are centrally handled.
- CORS origins are explicitly configured in `CORS_ORIGINS`.
- Helmet sets baseline HTTP security headers.
- Rate limiting is enabled under `/api`.

## 7. Initial database models

The initial migration creates:

- `users`
- `roles`
- `user_roles`
- `refresh_sessions`

This is intentionally a foundation, not the complete marketplace schema. Authentication behavior and role seeding are implemented in Phase 4.

## 8. Security notes and known limitations

- Do not expose PostgreSQL or Redis ports publicly in production.
- Use managed secrets or a secrets manager in deployed environments.
- Configure TLS at the ingress/reverse proxy.
- Configure `trust proxy` to match the actual trusted proxy topology; the current production default assumes one trusted proxy.
- The current CORS policy is an origin allowlist, not authentication or authorization.
- The rate limiter currently uses its default in-memory store. For multi-instance production deployment, configure a shared Redis-backed rate-limit store.
- The current health routes are operational checks, not a monitoring/metrics system.
- Chapa webhook raw-body verification will be implemented with the payment integration; do not route provider webhooks through a JSON parser that destroys the exact raw bytes needed for signature verification.
- No authentication, payment, seller, product, or order feature is claimed as implemented in this phase.

## 9. Folder layout

```text
src/
  app.js
  server.js
  config/
  middleware/
  routes/
prisma/
  schema.prisma
  migrations/
tests/
```

## 10. Next phase

Phase 4 implements registration, login, password hashing, refresh-session rotation, logout/revocation, role assignment, and resource authorization.

## Phase 4 — Authentication and authorization

### Apply the authentication migration and seed system roles

After starting the Compose services, run:

```bash
npm run db:migrate:deploy
npm run db:seed
```

The Compose API startup already runs `prisma migrate deploy`. The seed command is safe to run repeatedly and creates `CUSTOMER`, `SELLER`, and `ADMIN` roles. **Do not assign `ADMIN` based on a public registration request.** Admin assignment must be a controlled operator action.

### Authentication endpoints

All endpoints are under `/api/v1/auth`.

| Method | Path | Purpose |
|---|---|---|
| POST | `/register` | Create a pending customer account |
| POST | `/verify-email` | Consume a one-time email verification token |
| POST | `/login` | Verify credentials and issue an access token + HttpOnly refresh cookie |
| POST | `/refresh` | Rotate the refresh cookie and issue a new access token |
| POST | `/logout` | Revoke the presented refresh session |
| POST | `/logout-all` | Revoke all refresh sessions and invalidate all access tokens |
| GET | `/me` | Return the authenticated user's profile |
| POST | `/password/forgot` | Request a password reset without account enumeration |
| POST | `/password/reset` | Consume a one-time reset token and revoke sessions |

Example registration payload:

```json
{
  "email": "customer@example.com",
  "password": "Use-A-Unique-Password-93!",
  "firstName": "Aster",
  "lastName": "Tesfaye"
}
```

Passwords require at least 12 characters and uppercase, lowercase, numeric, and symbol characters. Passwords are hashed with Argon2id. The registration schema rejects extra fields, including `role`, to prevent self-assigned privileges.

In `development` and `test` only, registration and password-reset responses include a development token so the flows can be exercised before an email provider is integrated. These fields are never returned in production. **Email delivery is not implemented yet**: connect a transactional email provider before deploying registration or password recovery to real users. The forgot-password response is intentionally generic.

Login and refresh return the short-lived access JWT in JSON. The refresh token is placed in an HttpOnly cookie scoped to `/api/v1/auth`; browser clients should not read or store it in JavaScript. Send the access JWT as `Authorization: Bearer <accessToken>`. The cookie uses `SameSite=Strict` and is `Secure` in production. Keep the frontend and API on a compatible site arrangement; if deployment requires cross-site cookies, design explicit CSRF protection before changing SameSite settings.

### Authorization middleware

- `authenticate` validates JWT signature, issuer, audience, token type, account status, and token version. It loads roles from PostgreSQL on each request, so role changes take effect immediately.
- `authorize("ADMIN")` restricts a route to the specified role(s).
- `authorizeSelfOrRole({ roles: ["ADMIN"] })` permits a user to access their own user-ID-scoped resource or an explicitly privileged role.

Example route composition:

```js
router.get("/users/:userId/private", authenticate,
  authorizeSelfOrRole({ roles: ["ADMIN"] }), controller.getPrivateUserData);
router.post("/admin/maintenance", authenticate, authorize("ADMIN"), controller.runMaintenance);
```

Do not treat these examples as substitutes for domain-level checks. Seller ownership, order ownership, and tenant boundaries must be enforced in the query/service layer as well as at the route boundary.

### Session security notes

- Refresh tokens are 48 random bytes; only SHA-256 digests are persisted.
- Rotation conditionally revokes the prior token and creates its replacement in a serializable transaction. Reuse of a revoked token revokes the remaining token family.
- Logout-all and password reset increment `users.token_version`, invalidating already-issued access JWTs immediately.
- Single-session logout revokes its refresh token; an already-issued access token can remain valid for at most its 10-minute lifetime. Keep access-token TTL short.
- Expired token rows need a scheduled cleanup job; that worker is intentionally deferred to the background-jobs phase.
- Add distributed rate-limit storage (Redis) before horizontal production scaling; the current express-rate-limit default store is process-local.
- Add email delivery, audit events, security alerts, and account recovery operational controls before production launch.

### Tests

```bash
npm test
npm run test:coverage
```

The Phase 4 unit tests cover validation, rejection of client-supplied roles, opaque token hashing, role checks, and user-resource ownership checks. Database-backed registration, refresh-rotation race, token-reuse, and end-to-end session tests still require an integration-test database and are not claimed as passing by the unit suite.

## Phase 5 — Profiles, seller onboarding, and stores

Apply the new migration from the API container (recommended for the existing Compose setup):

```powershell
docker compose exec api npx prisma migrate deploy
docker compose exec api npx prisma migrate status
```

Then regenerate Prisma Client in the API container if your image does not already do so during startup:

```powershell
docker compose exec api npx prisma generate
```

### Endpoints

All routes are prefixed with `/api/v1` and require a valid access token except the existing auth and health routes.

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/profile/me` | Any authenticated user | Read own profile |
| PATCH | `/profile/me` | Any authenticated user | Update own name, phone, or avatar URL |
| POST | `/profile/me/seller-applications` | Any authenticated user | Submit a seller application |
| GET | `/profile/me/seller-applications` | Any authenticated user | Read own application history |
| GET | `/admin/seller-applications` | ADMIN | List applications (defaults to PENDING; optional `status`) |
| PATCH | `/admin/seller-applications/:applicationId/review` | ADMIN | Approve or reject an application |
| PATCH | `/admin/sellers/:sellerUserId/status` | ADMIN | Suspend, reactivate, or deactivate a seller |
| GET | `/seller/store` | Active SELLER | Read own store |
| POST | `/seller/store` | Active SELLER | Create the seller's one store |
| PATCH | `/seller/store` | Active SELLER | Update own store |

### Seller onboarding invariants

- Public registration continues to assign only `CUSTOMER`; no request body can assign `SELLER` or `ADMIN`.
- Submitting an application does not grant the SELLER role or create a seller profile.
- Admin approval is one transaction: claim the pending application, create the seller profile, assign the seeded SELLER role, and write the initial seller-status event. Concurrent or repeated reviews cannot approve the same application twice.
- Rejection requires a review note. A rejected applicant may submit a new application; the database permits at most one pending application per user.
- Seller endpoints require both the SELLER role and an ACTIVE seller profile. A suspended or deactivated seller is blocked even though their historical SELLER role remains assigned.
- Store queries first resolve the seller profile from the authenticated user ID. Clients never supply a seller ID or store ID to choose which store is read or updated.
- Seller status transitions: ACTIVE -> SUSPENDED or DEACTIVATED; SUSPENDED -> ACTIVE or DEACTIVATED; DEACTIVATED is terminal. Every transition is recorded with the acting admin and reason.
- One store per seller profile. Store slugs are unique; changing a store name updates its slug and may return a conflict if the slug is taken.

### Example payloads

Seller application:

```json
{
  "legalName": "Example Trading PLC",
  "displayName": "Example Shop",
  "businessType": "Retail",
  "registrationNumber": "REG-12345",
  "contactPhone": "+251911000000",
  "addressLine": "Main Road 10",
  "city": "Addis Ababa",
  "region": "Addis Ababa",
  "country": "Ethiopia"
}
```

Admin approval:

```json
{ "decision": "APPROVE", "reviewNote": "Documents reviewed" }
```

Admin rejection:

```json
{ "decision": "REJECT", "reviewNote": "Business registration document is missing" }
```

Seller status change:

```json
{ "status": "SUSPENDED", "reason": "Policy review pending" }
```

### Phase 5 verification

```powershell
npm test
npm run test:coverage
npm run db:validate
docker compose exec api npx prisma migrate deploy
docker compose exec api npx prisma migrate status
```

The included Phase 5 tests cover strict request validation, rejection of client-controlled privilege fields, active-seller gating, and store ownership scoping. They are not a substitute for database-backed integration tests against PostgreSQL. Before production, add integration tests for concurrent application review, duplicate pending application races, role assignment rollback, seller status transitions, and database isolation. Also add an audited admin provisioning process; never expose admin role assignment through a public endpoint.


## Phase 7
See `docs-phase7.md` for cart, checkout, order, reservation invariants, and endpoints.
