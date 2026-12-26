-- Widen monetary columns to support ISO-4217 currencies with 0, 2, or 3 minor units.
-- Existing Decimal(12,2)/Decimal(14,2) values are preserved exactly; no rows are dropped.
ALTER TABLE "products" ALTER COLUMN "price" TYPE DECIMAL(18,4);
ALTER TABLE "customer_orders" ALTER COLUMN "subtotal" TYPE DECIMAL(18,4), ALTER COLUMN "total" TYPE DECIMAL(18,4);
ALTER TABLE "seller_orders" ALTER COLUMN "subtotal" TYPE DECIMAL(18,4);
ALTER TABLE "order_items" ALTER COLUMN "unit_price" TYPE DECIMAL(18,4), ALTER COLUMN "line_total" TYPE DECIMAL(18,4);
ALTER TABLE "payment_attempts" ALTER COLUMN "amount" TYPE DECIMAL(18,4);
ALTER TABLE "payment_transactions" ALTER COLUMN "amount" TYPE DECIMAL(18,4);
ALTER TABLE "refund_requests" ALTER COLUMN "amount" TYPE DECIMAL(18,4);
ALTER TABLE "return_requests" ALTER COLUMN "requested_amount" TYPE DECIMAL(18,4);
ALTER TABLE "return_request_items" ALTER COLUMN "unit_price" TYPE DECIMAL(18,4), ALTER COLUMN "amount" TYPE DECIMAL(18,4);
ALTER TABLE "seller_settlements" ALTER COLUMN "gross_amount" TYPE DECIMAL(18,4), ALTER COLUMN "commission_amount" TYPE DECIMAL(18,4), ALTER COLUMN "net_amount" TYPE DECIMAL(18,4);
ALTER TABLE "payout_requests" ALTER COLUMN "amount" TYPE DECIMAL(18,4);
ALTER TABLE "seller_ledger_entries" ALTER COLUMN "amount" TYPE DECIMAL(18,4);
