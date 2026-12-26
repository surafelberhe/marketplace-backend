# Phase 8 patch — Payments foundation

This patch adds provider-neutral payment lifecycle foundations. It does not enable a real payment provider. Read `docs/phase8-payments.md` before applying.

No `.env` file, credentials, or new npm dependency is included. Existing database rows are preserved; migration is additive except for adding `PAID` to the existing `OrderStatus` enum.
