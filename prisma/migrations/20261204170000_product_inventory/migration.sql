CREATE TYPE "ProductStatus" AS ENUM ('DRAFT', 'ACTIVE', 'ARCHIVED');
CREATE TYPE "InventoryMovementType" AS ENUM ('INITIAL_STOCK', 'RESTOCK', 'ADJUSTMENT', 'DAMAGE');

CREATE TABLE "categories" (
  "id" UUID NOT NULL,
  "name" VARCHAR(100) NOT NULL,
  "slug" VARCHAR(120) NOT NULL,
  "description" VARCHAR(500),
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "parent_id" UUID,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "products" (
  "id" UUID NOT NULL,
  "store_id" UUID NOT NULL,
  "category_id" UUID,
  "name" VARCHAR(180) NOT NULL,
  "slug" VARCHAR(200) NOT NULL,
  "description" VARCHAR(5000),
  "sku" VARCHAR(80) NOT NULL,
  "price" DECIMAL(12,2) NOT NULL,
  "currency_code" CHAR(3) NOT NULL,
  "status" "ProductStatus" NOT NULL DEFAULT 'DRAFT',
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "products_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "products_price_nonnegative_check" CHECK ("price" >= 0),
  CONSTRAINT "products_currency_code_format_check" CHECK ("currency_code" ~ '^[A-Z]{3}$')
);
CREATE TABLE "product_images" (
  "id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "url" VARCHAR(2048) NOT NULL,
  "alt_text" VARCHAR(255),
  "position" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_images_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_images_position_nonnegative_check" CHECK ("position" >= 0)
);
CREATE TABLE "inventory" (
  "id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "on_hand" INTEGER NOT NULL DEFAULT 0,
  "reserved" INTEGER NOT NULL DEFAULT 0,
  "version" INTEGER NOT NULL DEFAULT 0,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "inventory_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inventory_on_hand_nonnegative_check" CHECK ("on_hand" >= 0),
  CONSTRAINT "inventory_reserved_nonnegative_check" CHECK ("reserved" >= 0),
  CONSTRAINT "inventory_reserved_lte_on_hand_check" CHECK ("reserved" <= "on_hand"),
  CONSTRAINT "inventory_version_nonnegative_check" CHECK ("version" >= 0)
);
CREATE TABLE "inventory_movements" (
  "id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "actor_id" UUID NOT NULL,
  "type" "InventoryMovementType" NOT NULL,
  "quantity_delta" INTEGER NOT NULL,
  "note" VARCHAR(1000),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inventory_movements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inventory_movement_nonzero_check" CHECK ("quantity_delta" <> 0),
  CONSTRAINT "inventory_movement_restock_positive_check" CHECK ("type" <> 'RESTOCK' OR "quantity_delta" > 0),
  CONSTRAINT "inventory_movement_damage_negative_check" CHECK ("type" <> 'DAMAGE' OR "quantity_delta" < 0),
  CONSTRAINT "inventory_movement_initial_positive_check" CHECK ("type" <> 'INITIAL_STOCK' OR "quantity_delta" > 0)
);

CREATE UNIQUE INDEX "categories_slug_key" ON "categories"("slug");
CREATE INDEX "categories_parent_id_is_active_idx" ON "categories"("parent_id", "is_active");
CREATE UNIQUE INDEX "products_store_id_sku_key" ON "products"("store_id", "sku");
CREATE UNIQUE INDEX "products_store_id_slug_key" ON "products"("store_id", "slug");
CREATE INDEX "products_store_id_status_created_at_idx" ON "products"("store_id", "status", "created_at");
CREATE INDEX "products_category_id_status_idx" ON "products"("category_id", "status");
CREATE INDEX "product_images_product_id_position_idx" ON "product_images"("product_id", "position");
CREATE UNIQUE INDEX "inventory_product_id_key" ON "inventory"("product_id");
CREATE INDEX "inventory_movements_product_id_created_at_idx" ON "inventory_movements"("product_id", "created_at");
CREATE INDEX "inventory_movements_actor_id_created_at_idx" ON "inventory_movements"("actor_id", "created_at");

ALTER TABLE "categories" ADD CONSTRAINT "categories_parent_id_fkey"
  FOREIGN KEY ("parent_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "products" ADD CONSTRAINT "products_store_id_fkey"
  FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "products" ADD CONSTRAINT "products_category_id_fkey"
  FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "product_images" ADD CONSTRAINT "product_images_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inventory" ADD CONSTRAINT "inventory_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_actor_id_fkey"
  FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
