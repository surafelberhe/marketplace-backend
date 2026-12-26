
CREATE TYPE "CartStatus" AS ENUM ('ACTIVE', 'CHECKED_OUT');
CREATE TYPE "OrderStatus" AS ENUM ('PENDING_PAYMENT', 'CANCELLED');

CREATE TABLE "carts" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "status" "CartStatus" NOT NULL DEFAULT 'ACTIVE',
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "carts_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "carts_user_id_key" ON "carts"("user_id");
ALTER TABLE "carts" ADD CONSTRAINT "carts_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "cart_items" (
  "id" UUID NOT NULL,
  "cart_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "quantity" INTEGER NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "cart_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "cart_items_quantity_check" CHECK ("quantity" > 0 AND "quantity" <= 100000)
);
CREATE UNIQUE INDEX "cart_items_cart_id_product_id_key" ON "cart_items"("cart_id","product_id");
CREATE INDEX "cart_items_product_id_idx" ON "cart_items"("product_id");
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_cart_id_fkey"
  FOREIGN KEY ("cart_id") REFERENCES "carts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "customer_orders" (
  "id" UUID NOT NULL,
  "order_number" VARCHAR(40) NOT NULL,
  "customer_id" UUID NOT NULL,
  "status" "OrderStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
  "currency_code" CHAR(3) NOT NULL,
  "subtotal" DECIMAL(14,2) NOT NULL,
  "total" DECIMAL(14,2) NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "customer_orders_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "customer_orders_amounts_check" CHECK ("subtotal" >= 0 AND "total" >= 0)
);
CREATE UNIQUE INDEX "customer_orders_order_number_key" ON "customer_orders"("order_number");
CREATE INDEX "customer_orders_customer_id_created_at_idx" ON "customer_orders"("customer_id","created_at");
CREATE INDEX "customer_orders_status_created_at_idx" ON "customer_orders"("status","created_at");
ALTER TABLE "customer_orders" ADD CONSTRAINT "customer_orders_customer_id_fkey"
  FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "seller_orders" (
  "id" UUID NOT NULL,
  "customer_order_id" UUID NOT NULL,
  "seller_id" UUID NOT NULL,
  "status" "OrderStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
  "currency_code" CHAR(3) NOT NULL,
  "subtotal" DECIMAL(14,2) NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "seller_orders_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "seller_orders_subtotal_check" CHECK ("subtotal" >= 0)
);
CREATE UNIQUE INDEX "seller_orders_customer_order_id_seller_id_key" ON "seller_orders"("customer_order_id","seller_id");
CREATE INDEX "seller_orders_seller_id_status_created_at_idx" ON "seller_orders"("seller_id","status","created_at");
ALTER TABLE "seller_orders" ADD CONSTRAINT "seller_orders_customer_order_id_fkey"
  FOREIGN KEY ("customer_order_id") REFERENCES "customer_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "seller_orders" ADD CONSTRAINT "seller_orders_seller_id_fkey"
  FOREIGN KEY ("seller_id") REFERENCES "seller_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "order_items" (
  "id" UUID NOT NULL,
  "seller_order_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "product_name" VARCHAR(180) NOT NULL,
  "sku" VARCHAR(80) NOT NULL,
  "quantity" INTEGER NOT NULL,
  "unit_price" DECIMAL(12,2) NOT NULL,
  "line_total" DECIMAL(14,2) NOT NULL,
  "currency_code" CHAR(3) NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "order_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "order_items_quantity_check" CHECK ("quantity" > 0),
  CONSTRAINT "order_items_amounts_check" CHECK ("unit_price" >= 0 AND "line_total" >= 0)
);
CREATE INDEX "order_items_product_id_idx" ON "order_items"("product_id");
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_seller_order_id_fkey"
  FOREIGN KEY ("seller_order_id") REFERENCES "seller_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
