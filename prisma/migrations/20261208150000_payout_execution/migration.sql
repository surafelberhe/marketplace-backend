-- Durable provider dispatch and reconciliation metadata for seller payouts.
-- Existing payout rows remain intact; no funds or ledger entries are changed.
ALTER TABLE "payout_requests"
  ADD COLUMN "provider_status" VARCHAR(50),
  ADD COLUMN "provider_last_error" VARCHAR(1000),
  ADD COLUMN "provider_attempt_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "provider_next_attempt_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "provider_locked_at" TIMESTAMPTZ(3),
  ADD COLUMN "provider_lock_token" UUID;

CREATE INDEX "payout_requests_status_provider_next_attempt_at_provider_locked_at_idx"
  ON "payout_requests"("status", "provider_next_attempt_at", "provider_locked_at");
