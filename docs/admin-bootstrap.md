# Administrator Bootstrap

## One-time first administrator bootstrap

This project intentionally has no public administrator-registration endpoint. The bootstrap command promotes an existing account only when:

- The account exists.
- Its email is verified.
- Its status is ACTIVE.
- No account currently has the ADMIN role.
- The ADMIN system role has been seeded.

The command uses a PostgreSQL transaction-scoped advisory lock. It fails closed if an administrator already exists.

## Procedure

1. Configure the private `.env` file and confirm the target database.
2. Apply migrations:

   ```powershell
   npx prisma migrate deploy
   ```

3. Seed system roles if necessary:

   ```powershell
   npm run db:seed
   ```

4. Register a normal account through `POST /api/v1/auth/register`.
5. Verify its email through `POST /api/v1/auth/verify-email`.
6. Set the email of the verified account in the current PowerShell session:

   ```powershell
   $env:ADMIN_BOOTSTRAP_EMAIL = Read-Host "Email of verified account"
   npm run admin:bootstrap
   Remove-Item Env:ADMIN_BOOTSTRAP_EMAIL
   ```

7. Sign in again. Existing access tokens do not gain the new role; a fresh login is required.
8. Verify access to `GET /api/v1/admin/seller-applications`.

Run the focused test:

```powershell
npm test -- --runInBand tests/admin-bootstrap.test.js
```

Do not run this against a production database until the target database and intended account identity have been independently confirmed. Protect the bootstrap operation as a controlled administrative action.
