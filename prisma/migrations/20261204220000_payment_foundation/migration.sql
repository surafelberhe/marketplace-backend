-- Payment foundation: provider-neutral attempts, webhook inbox, immutable transaction ledger, refund requests.
ALTER TYPE "OrderStatus" ADD VALUE 'PAID';
CREATE TYPE "PaymentAttemptStatus" AS ENUM ('INITIATED', 'PENDING', 'SUCCEEDED', 'FAILED', 'CANCELLED');
CREATE TYPE "PaymentTransactionType" AS ENUM ('CAPTURE', 'REFUND');
CREATE TYPE "RefundRequestStatus" AS ENUM ('REQUESTED', 'PROCESSING', 'SUCCEEDED', 'FAILED');

CREATE TABLE "payment_attempts" (
  "id" UUID NOT NULL,
  "order_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "provider_code" VARCHAR(50) NOT NULL,
  "status" "PaymentAttemptStatus" NOT NULL DEFAULT 'INITIATED',
  "amount" DECIMAL(14,2) NOT NULL,
  "currency_code" CHAR(3) NOT NULL,
  "idempotency_key" VARCHAR(120) NOT NULL,
  "provider_reference" VARCHAR(180),
  "checkout_url" VARCHAR(2048),
  "expires_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "payment_attempts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payment_attempts_amount_check" CHECK ("amount" > 0),
  CONSTRAINT "payment_attempts_currency_check" CHECK ("currency_code" ~ '^[A-Z]{3}$')
);
CREATE UNIQUE INDEX "payment_attempts_user_id_idempotency_key_key" ON "payment_attempts"("user_id", "idempotency_key");
CREATE UNIQUE INDEX "payment_attempts_provider_code_provider_reference_key" ON "payment_attempts"("provider_code", "provider_reference");
CREATE INDEX "payment_attempts_order_id_created_at_idx" ON "payment_attempts"("order_id", "created_at");
CREATE INDEX "payment_attempts_user_id_created_at_idx" ON "payment_attempts"("user_id", "created_at");
CREATE INDEX "payment_attempts_status_expires_at_idx" ON "payment_attempts"("status", "expires_at");
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "customer_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "payment_webhook_events" (
  "id" UUID NOT NULL,
  "provider_code" VARCHAR(50) NOT NULL,
  "event_id" VARCHAR(180) NOT NULL,
  "payload_hash" CHAR(64) NOT NULL,
  "processed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_webhook_events_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "payment_webhook_events_provider_code_event_id_key" ON "payment_webhook_events"("provider_code", "event_id");
CREATE INDEX "payment_webhook_events_processed_at_idx" ON "payment_webhook_events"("processed_at");

CREATE TABLE "payment_transactions" (
  "id" UUID NOT NULL,
  "payment_attempt_id" UUID NOT NULL,
  "order_id" UUID NOT NULL,
  "type" "PaymentTransactionType" NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "currency_code" CHAR(3) NOT NULL,
  "external_reference" VARCHAR(180),
  "idempotency_key" VARCHAR(180) NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_transactions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payment_transactions_amount_check" CHECK ("amount" > 0)
);
CREATE UNIQUE INDEX "payment_transactions_idempotency_key_key" ON "payment_transactions"("idempotency_key");
CREATE INDEX "payment_transactions_order_id_created_at_idx" ON "payment_transactions"("order_id", "created_at");
CREATE INDEX "payment_transactions_payment_attempt_id_created_at_idx" ON "payment_transactions"("payment_attempt_id", "created_at");
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_payment_attempt_id_fkey" FOREIGN KEY ("payment_attempt_id") REFERENCES "payment_attempts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "customer_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "refund_requests" (
  "id" UUID NOT NULL,
  "payment_attempt_id" UUID NOT NULL,
  "order_id" UUID NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "currency_code" CHAR(3) NOT NULL,
  "status" "RefundRequestStatus" NOT NULL DEFAULT 'REQUESTED',
  "reason" VARCHAR(500) NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "refund_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "refund_requests_amount_check" CHECK ("amount" > 0)
);
CREATE INDEX "refund_requests_status_created_at_idx" ON "refund_requests"("status", "created_at");
CREATE INDEX "refund_requests_order_id_created_at_idx" ON "refund_requests"("order_id", "created_at");
ALTER TABLE "refund_requests" ADD CONSTRAINT "refund_requests_payment_attempt_id_fkey" FOREIGN KEY ("payment_attempt_id") REFERENCES "payment_attempts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "refund_requests" ADD CONSTRAINT "refund_requests_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "customer_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Application code treats payment_transactions as append-only. Restrict direct UPDATE/DELETE via DB permissions in deployment.
