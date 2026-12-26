# Marketplace Backend — Phase 12

Phase 12 adds unpaid order expiration, item-level return requests, refund reconciliation, and seller ledger reversals.

Read `docs/phase12-order-returns-refunds.md` before enabling the scheduled expiry task or processing refunds.

This is an additive migration. It does not connect a payment provider, initiate refunds, transfer payouts, or automatically restock returned goods.
