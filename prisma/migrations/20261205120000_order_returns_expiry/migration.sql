-- Phase 12: unpaid-order expiry and auditable item-level returns/refunds.
ALTER TABLE "customer_orders"
  ADD COLUMN "expires_at" TIMESTAMPTZ(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP + INTERVAL '30 minutes'),
  ADD COLUMN "expired_at" TIMESTAMPTZ(3);
CREATE INDEX "customer_orders_status_expires_at_idx" ON "customer_orders"("status", "expires_at");

CREATE TYPE "ReturnRequestStatus" AS ENUM ('REQUESTED', 'APPROVED', 'REJECTED', 'RECEIVED', 'REFUNDED');

CREATE TABLE "return_requests" (
  "id" UUID NOT NULL,
  "customer_id" UUID NOT NULL,
  "seller_order_id" UUID NOT NULL,
  "status" "ReturnRequestStatus" NOT NULL DEFAULT 'REQUESTED',
  "reason" VARCHAR(1000) NOT NULL,
  "requested_amount" DECIMAL(14,2) NOT NULL,
  "currency_code" CHAR(3) NOT NULL,
  "review_note" VARCHAR(1000),
  "reviewed_by_id" UUID,
  "reviewed_at" TIMESTAMPTZ(3),
  "received_at" TIMESTAMPTZ(3),
  "refunded_at" TIMESTAMPTZ(3),
  "refund_reference" VARCHAR(180),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "return_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "return_requests_amount_check" CHECK ("requested_amount" > 0),
  CONSTRAINT "return_requests_currency_check" CHECK ("currency_code" ~ '^[A-Z]{3}$')
);
CREATE INDEX "return_requests_customer_id_created_at_idx" ON "return_requests"("customer_id", "created_at");
CREATE INDEX "return_requests_seller_order_id_status_created_at_idx" ON "return_requests"("seller_order_id", "status", "created_at");
CREATE INDEX "return_requests_status_created_at_idx" ON "return_requests"("status", "created_at");
CREATE UNIQUE INDEX "return_requests_one_open_per_seller_order_key"
  ON "return_requests"("seller_order_id")
  WHERE "status" IN ('REQUESTED', 'APPROVED', 'RECEIVED');
CREATE UNIQUE INDEX "return_requests_refund_reference_key"
  ON "return_requests"("refund_reference") WHERE "refund_reference" IS NOT NULL;
ALTER TABLE "return_requests"
  ADD CONSTRAINT "return_requests_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "return_requests_seller_order_id_fkey" FOREIGN KEY ("seller_order_id") REFERENCES "seller_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "return_requests_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "return_request_items" (
  "id" UUID NOT NULL,
  "return_request_id" UUID NOT NULL,
  "order_item_id" UUID NOT NULL,
  "quantity" INTEGER NOT NULL,
  "unit_price" DECIMAL(12,2) NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "return_request_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "return_request_items_quantity_check" CHECK ("quantity" > 0),
  CONSTRAINT "return_request_items_amount_check" CHECK ("amount" > 0 AND "amount" = "unit_price" * "quantity")
);
CREATE UNIQUE INDEX "return_request_items_return_request_id_order_item_id_key"
  ON "return_request_items"("return_request_id", "order_item_id");
CREATE INDEX "return_request_items_order_item_id_idx" ON "return_request_items"("order_item_id");
ALTER TABLE "return_request_items"
  ADD CONSTRAINT "return_request_items_return_request_id_fkey" FOREIGN KEY ("return_request_id") REFERENCES "return_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "return_request_items_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "return_request_events" (
  "id" UUID NOT NULL,
  "return_request_id" UUID NOT NULL,
  "actor_id" UUID NOT NULL,
  "status" "ReturnRequestStatus" NOT NULL,
  "note" VARCHAR(1000),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "return_request_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "return_request_events_return_request_id_created_at_idx"
  ON "return_request_events"("return_request_id", "created_at");
ALTER TABLE "return_request_events"
  ADD CONSTRAINT "return_request_events_return_request_id_fkey" FOREIGN KEY ("return_request_id") REFERENCES "return_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "return_request_events_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payment_transactions" ADD COLUMN "return_request_id" UUID;
CREATE UNIQUE INDEX "payment_transactions_return_request_id_key" ON "payment_transactions"("return_request_id");
ALTER TABLE "payment_transactions"
  ADD CONSTRAINT "payment_transactions_return_request_id_fkey"
  FOREIGN KEY ("return_request_id") REFERENCES "return_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "refund_requests"
  ADD COLUMN "reviewed_by_id" UUID,
  ADD COLUMN "provider_refund_reference" VARCHAR(180),
  ADD COLUMN "refunded_at" TIMESTAMPTZ(3);
CREATE UNIQUE INDEX "refund_requests_provider_refund_reference_key"
  ON "refund_requests"("provider_refund_reference")
  WHERE "provider_refund_reference" IS NOT NULL;
ALTER TABLE "refund_requests"
  ADD CONSTRAINT "refund_requests_reviewed_by_id_fkey"
  FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
