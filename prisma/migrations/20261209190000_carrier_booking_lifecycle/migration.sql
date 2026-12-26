CREATE TYPE "CarrierBookingStatus" AS ENUM ('PENDING', 'BOOKED', 'FAILED', 'UNKNOWN');

ALTER TABLE "shipments"
  ALTER COLUMN "tracking_number" DROP NOT NULL,
  ADD COLUMN "provider_shipment_id" VARCHAR(180),
  ADD COLUMN "booking_status" "CarrierBookingStatus" NOT NULL DEFAULT 'BOOKED',
  ADD COLUMN "booking_idempotency_key" VARCHAR(120),
  ADD COLUMN "booking_error_code" VARCHAR(100),
  ADD COLUMN "last_tracking_sync_at" TIMESTAMPTZ(3);

CREATE UNIQUE INDEX "shipments_booking_idempotency_key_key"
  ON "shipments"("booking_idempotency_key");

CREATE INDEX "shipments_booking_status_updated_at_idx"
  ON "shipments"("booking_status", "updated_at");
