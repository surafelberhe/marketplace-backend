# Prisma schema and migrations

The Prisma schema is the source of truth for PostgreSQL models. The migration history is additive and must be preserved.

## Migration workflow

- Local development: `npx prisma migrate dev --name descriptive_change`
- Apply committed migrations: `npx prisma migrate deploy`
- Check state: `npx prisma migrate status`
- Validate schema: `npx prisma validate`

Never edit an already-applied migration to change production schema history. Create a new migration. Never use `prisma migrate reset` on a database containing data that must be retained.

## Currency precision migration

`20261206190000_currency_precision` widens monetary columns to `DECIMAL(18,4)`. This is a precision/scale widening that preserves existing values. Application validation uses ISO currency minor-unit metadata; ETB is the only enabled transaction currency in this baseline. Other market entries remain disabled until all provider, tax, shipping, settlement, localization, and legal requirements are approved.
