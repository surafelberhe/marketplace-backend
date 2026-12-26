CREATE TYPE "SellerApplicationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
CREATE TYPE "SellerStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'DEACTIVATED');
CREATE TYPE "StoreStatus" AS ENUM ('ACTIVE', 'PAUSED');

ALTER TABLE "users"
  ADD COLUMN "phone_number" VARCHAR(30),
  ADD COLUMN "avatar_url" VARCHAR(2048);

CREATE TABLE "seller_applications" (
  "id" UUID NOT NULL,
  "applicant_id" UUID NOT NULL,
  "legal_name" VARCHAR(180) NOT NULL,
  "display_name" VARCHAR(120) NOT NULL,
  "business_type" VARCHAR(80) NOT NULL,
  "registration_number" VARCHAR(100),
  "tax_id" VARCHAR(100),
  "contact_phone" VARCHAR(30) NOT NULL,
  "address_line" VARCHAR(255) NOT NULL,
  "city" VARCHAR(100) NOT NULL,
  "region" VARCHAR(100),
  "country" VARCHAR(100) NOT NULL,
  "status" "SellerApplicationStatus" NOT NULL DEFAULT 'PENDING',
  "review_note" VARCHAR(1000),
  "reviewed_by_id" UUID,
  "reviewed_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "seller_applications_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "seller_applications_applicant_id_created_at_idx" ON "seller_applications"("applicant_id", "created_at");
CREATE INDEX "seller_applications_status_created_at_idx" ON "seller_applications"("status", "created_at");
CREATE UNIQUE INDEX "seller_applications_one_pending_per_applicant" ON "seller_applications"("applicant_id") WHERE "status" = 'PENDING';
ALTER TABLE "seller_applications" ADD CONSTRAINT "seller_applications_applicant_id_fkey" FOREIGN KEY ("applicant_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "seller_applications" ADD CONSTRAINT "seller_applications_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "seller_profiles" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "status" "SellerStatus" NOT NULL DEFAULT 'ACTIVE',
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "seller_profiles_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "seller_profiles_user_id_key" ON "seller_profiles"("user_id");
ALTER TABLE "seller_profiles" ADD CONSTRAINT "seller_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "stores" (
  "id" UUID NOT NULL,
  "seller_id" UUID NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "slug" VARCHAR(140) NOT NULL,
  "description" VARCHAR(2000),
  "logo_url" VARCHAR(2048),
  "status" "StoreStatus" NOT NULL DEFAULT 'ACTIVE',
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "stores_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "stores_seller_id_key" ON "stores"("seller_id");
CREATE UNIQUE INDEX "stores_slug_key" ON "stores"("slug");
CREATE INDEX "stores_status_created_at_idx" ON "stores"("status", "created_at");
ALTER TABLE "stores" ADD CONSTRAINT "stores_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "seller_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "seller_status_events" (
  "id" UUID NOT NULL,
  "seller_profile_id" UUID NOT NULL,
  "actor_id" UUID NOT NULL,
  "from_status" "SellerStatus",
  "to_status" "SellerStatus" NOT NULL,
  "reason" VARCHAR(1000),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "seller_status_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "seller_status_events_seller_profile_id_created_at_idx" ON "seller_status_events"("seller_profile_id", "created_at");
ALTER TABLE "seller_status_events" ADD CONSTRAINT "seller_status_events_seller_profile_id_fkey" FOREIGN KEY ("seller_profile_id") REFERENCES "seller_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "seller_status_events" ADD CONSTRAINT "seller_status_events_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
