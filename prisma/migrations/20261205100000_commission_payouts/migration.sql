-- Phase 11: commission snapshots, seller ledger and payout reservations.
CREATE TYPE "SellerLedgerEntryType" AS ENUM (
  'SALE_CREDIT', 'PAYOUT_HOLD', 'PAYOUT_RELEASE', 'PAYOUT_PAID',
  'ADJUSTMENT_CREDIT', 'ADJUSTMENT_DEBIT'
);
CREATE TYPE "PayoutRequestStatus" AS ENUM (
  'REQUESTED', 'APPROVED', 'REJECTED', 'PROCESSING', 'SUCCEEDED', 'FAILED'
);

CREATE TABLE "commission_rules" (
  "id" UUID NOT NULL,
  "currency_code" CHAR(3) NOT NULL,
  "rate_bps" INTEGER NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  "effective_from" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_by_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "commission_rules_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "commission_rules_rate_check" CHECK ("rate_bps" >= 0 AND "rate_bps" <= 10000),
  CONSTRAINT "commission_rules_currency_check" CHECK ("currency_code" ~ '^[A-Z]{3}$')
);
CREATE INDEX "commission_rules_currency_code_is_active_effective_from_idx"
  ON "commission_rules"("currency_code", "is_active", "effective_from");
CREATE UNIQUE INDEX "commission_rules_one_active_per_currency_key"
  ON "commission_rules"("currency_code") WHERE "is_active" = TRUE;
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "seller_settlements" (
  "id" UUID NOT NULL,
  "seller_order_id" UUID NOT NULL,
  "seller_id" UUID NOT NULL,
  "commission_rule_id" UUID NOT NULL,
  "currency_code" CHAR(3) NOT NULL,
  "gross_amount" DECIMAL(14,2) NOT NULL,
  "commission_amount" DECIMAL(14,2) NOT NULL,
  "net_amount" DECIMAL(14,2) NOT NULL,
  "rate_bps" INTEGER NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "seller_settlements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "seller_settlements_gross_check" CHECK ("gross_amount" >= 0),
  CONSTRAINT "seller_settlements_commission_check" CHECK ("commission_amount" >= 0 AND "commission_amount" <= "gross_amount"),
  CONSTRAINT "seller_settlements_net_check" CHECK ("net_amount" >= 0 AND "net_amount" = "gross_amount" - "commission_amount"),
  CONSTRAINT "seller_settlements_rate_check" CHECK ("rate_bps" >= 0 AND "rate_bps" <= 10000),
  CONSTRAINT "seller_settlements_currency_check" CHECK ("currency_code" ~ '^[A-Z]{3}$')
);
CREATE UNIQUE INDEX "seller_settlements_seller_order_id_key" ON "seller_settlements"("seller_order_id");
CREATE INDEX "seller_settlements_seller_id_currency_code_created_at_idx"
  ON "seller_settlements"("seller_id", "currency_code", "created_at");
ALTER TABLE "seller_settlements" ADD CONSTRAINT "seller_settlements_seller_order_id_fkey"
  FOREIGN KEY ("seller_order_id") REFERENCES "seller_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "seller_settlements" ADD CONSTRAINT "seller_settlements_seller_id_fkey"
  FOREIGN KEY ("seller_id") REFERENCES "seller_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "seller_settlements" ADD CONSTRAINT "seller_settlements_commission_rule_id_fkey"
  FOREIGN KEY ("commission_rule_id") REFERENCES "commission_rules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "payout_requests" (
  "id" UUID NOT NULL,
  "seller_id" UUID NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "currency_code" CHAR(3) NOT NULL,
  "status" "PayoutRequestStatus" NOT NULL DEFAULT 'REQUESTED',
  "idempotency_key" VARCHAR(120) NOT NULL,
  "destination_ref" VARCHAR(180) NOT NULL,
  "review_note" VARCHAR(1000),
  "reviewed_by_id" UUID,
  "reviewed_at" TIMESTAMPTZ(3),
  "provider_code" VARCHAR(50),
  "provider_reference" VARCHAR(180),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "payout_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payout_requests_amount_check" CHECK ("amount" > 0),
  CONSTRAINT "payout_requests_currency_check" CHECK ("currency_code" ~ '^[A-Z]{3}$')
);
CREATE UNIQUE INDEX "payout_requests_seller_id_idempotency_key_key"
  ON "payout_requests"("seller_id", "idempotency_key");
CREATE INDEX "payout_requests_seller_id_currency_code_status_created_at_idx"
  ON "payout_requests"("seller_id", "currency_code", "status", "created_at");
CREATE INDEX "payout_requests_status_created_at_idx" ON "payout_requests"("status", "created_at");
ALTER TABLE "payout_requests" ADD CONSTRAINT "payout_requests_seller_id_fkey"
  FOREIGN KEY ("seller_id") REFERENCES "seller_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payout_requests" ADD CONSTRAINT "payout_requests_reviewed_by_id_fkey"
  FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "seller_ledger_entries" (
  "id" UUID NOT NULL,
  "seller_id" UUID NOT NULL,
  "payout_request_id" UUID,
  "type" "SellerLedgerEntryType" NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "currency_code" CHAR(3) NOT NULL,
  "reference_key" VARCHAR(180) NOT NULL,
  "description" VARCHAR(500),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "seller_ledger_entries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "seller_ledger_entries_amount_check" CHECK ("amount" > 0),
  CONSTRAINT "seller_ledger_entries_currency_check" CHECK ("currency_code" ~ '^[A-Z]{3}$')
);
CREATE UNIQUE INDEX "seller_ledger_entries_reference_key_key" ON "seller_ledger_entries"("reference_key");
CREATE INDEX "seller_ledger_entries_seller_id_currency_code_created_at_idx"
  ON "seller_ledger_entries"("seller_id", "currency_code", "created_at");
CREATE INDEX "seller_ledger_entries_payout_request_id_type_idx"
  ON "seller_ledger_entries"("payout_request_id", "type");
ALTER TABLE "seller_ledger_entries" ADD CONSTRAINT "seller_ledger_entries_seller_id_fkey"
  FOREIGN KEY ("seller_id") REFERENCES "seller_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "seller_ledger_entries" ADD CONSTRAINT "seller_ledger_entries_payout_request_id_fkey"
  FOREIGN KEY ("payout_request_id") REFERENCES "payout_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Enforce append-only ledger history at the database layer, not just in application code.
CREATE FUNCTION reject_financial_record_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER seller_ledger_entries_no_update
  BEFORE UPDATE OR DELETE ON "seller_ledger_entries"
  FOR EACH ROW EXECUTE FUNCTION reject_financial_record_mutation();
CREATE TRIGGER seller_settlements_no_update
  BEFORE UPDATE OR DELETE ON "seller_settlements"
  FOR EACH ROW EXECUTE FUNCTION reject_financial_record_mutation();
