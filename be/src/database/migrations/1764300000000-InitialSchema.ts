import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1764300000000 implements MigrationInterface {
  name = 'InitialSchema1764300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('CREATE EXTENSION IF NOT EXISTS pgcrypto');

    await queryRunner.query(`
      CREATE TABLE products (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name varchar(255) NOT NULL,
        sku varchar(64) NOT NULL,
        price_cents bigint NOT NULL,
        inventory integer NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_products_sku UNIQUE (sku),
        CONSTRAINT chk_products_price_non_negative CHECK (price_cents >= 0),
        CONSTRAINT chk_products_inventory_non_negative CHECK (inventory >= 0)
      )
    `);

    await queryRunner.query(`
      CREATE TABLE carts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        status varchar(20) NOT NULL DEFAULT 'ACTIVE',
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT chk_carts_status CHECK (status IN ('ACTIVE', 'CHECKED_OUT'))
      )
    `);

    await queryRunner.query(`
      CREATE TABLE cart_items (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        cart_id uuid NOT NULL,
        product_id uuid NOT NULL,
        quantity integer NOT NULL,
        unit_price_cents bigint NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT fk_cart_items_cart FOREIGN KEY (cart_id) REFERENCES carts(id) ON DELETE CASCADE,
        CONSTRAINT fk_cart_items_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT,
        CONSTRAINT uq_cart_items_cart_product UNIQUE (cart_id, product_id),
        CONSTRAINT chk_cart_items_quantity_positive CHECK (quantity > 0),
        CONSTRAINT chk_cart_items_unit_price_non_negative CHECK (unit_price_cents >= 0)
      )
    `);

    await queryRunner.query(`
      CREATE TABLE coupons (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        code varchar(64) NOT NULL,
        discount_percent integer NOT NULL,
        milestone integer NOT NULL,
        status varchar(20) NOT NULL DEFAULT 'AVAILABLE',
        generated_at timestamptz NOT NULL DEFAULT now(),
        redeemed_at timestamptz,
        redeemed_order_id uuid,
        expires_at timestamptz,
        CONSTRAINT uq_coupons_code UNIQUE (code),
        CONSTRAINT uq_coupons_milestone UNIQUE (milestone),
        CONSTRAINT chk_coupons_discount_percent CHECK (discount_percent BETWEEN 1 AND 100),
        CONSTRAINT chk_coupons_milestone_positive CHECK (milestone > 0),
        CONSTRAINT chk_coupons_status CHECK (status IN ('AVAILABLE', 'REDEEMED')),
        CONSTRAINT chk_coupons_redemption_state CHECK (
          (status = 'REDEEMED' AND redeemed_at IS NOT NULL AND redeemed_order_id IS NOT NULL)
          OR (status = 'AVAILABLE' AND redeemed_at IS NULL AND redeemed_order_id IS NULL)
        )
      )
    `);

    await queryRunner.query(`
      CREATE TABLE orders (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        cart_id uuid NOT NULL,
        status varchar(20) NOT NULL DEFAULT 'PLACED',
        subtotal_cents bigint NOT NULL,
        discount_cents bigint NOT NULL DEFAULT 0,
        total_cents bigint NOT NULL,
        coupon_id uuid,
        coupon_code varchar(64),
        coupon_discount_percent integer,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT fk_orders_cart FOREIGN KEY (cart_id) REFERENCES carts(id) ON DELETE RESTRICT,
        CONSTRAINT fk_orders_coupon FOREIGN KEY (coupon_id) REFERENCES coupons(id) ON DELETE SET NULL,
        CONSTRAINT uq_orders_cart UNIQUE (cart_id),
        CONSTRAINT chk_orders_status CHECK (status IN ('PLACED')),
        CONSTRAINT chk_orders_subtotal_non_negative CHECK (subtotal_cents >= 0),
        CONSTRAINT chk_orders_discount_non_negative CHECK (discount_cents >= 0),
        CONSTRAINT chk_orders_discount_not_above_subtotal CHECK (discount_cents <= subtotal_cents),
        CONSTRAINT chk_orders_total_non_negative CHECK (total_cents >= 0),
        CONSTRAINT chk_orders_total_consistent CHECK (total_cents = subtotal_cents - discount_cents),
        CONSTRAINT chk_orders_coupon_discount_percent CHECK (
          coupon_discount_percent IS NULL OR coupon_discount_percent BETWEEN 1 AND 100
        )
      )
    `);

    await queryRunner.query(`
      ALTER TABLE coupons
        ADD CONSTRAINT fk_coupons_redeemed_order
        FOREIGN KEY (redeemed_order_id) REFERENCES orders(id) ON DELETE RESTRICT
    `);

    await queryRunner.query(`
      CREATE TABLE order_items (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        order_id uuid NOT NULL,
        product_id uuid NOT NULL,
        product_name varchar(255) NOT NULL,
        unit_price_cents bigint NOT NULL,
        quantity integer NOT NULL,
        line_total_cents bigint NOT NULL,
        CONSTRAINT fk_order_items_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
        CONSTRAINT fk_order_items_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT,
        CONSTRAINT uq_order_items_order_product UNIQUE (order_id, product_id),
        CONSTRAINT chk_order_items_quantity_positive CHECK (quantity > 0),
        CONSTRAINT chk_order_items_unit_price_non_negative CHECK (unit_price_cents >= 0),
        CONSTRAINT chk_order_items_line_total_non_negative CHECK (line_total_cents >= 0),
        CONSTRAINT chk_order_items_line_total_consistent CHECK (
          line_total_cents = unit_price_cents * quantity
        )
      )
    `);

    await queryRunner.query(`
      CREATE TABLE idempotency_records (
        key varchar(128) PRIMARY KEY,
        request_hash varchar(64) NOT NULL,
        status varchar(20) NOT NULL,
        response_status integer,
        response_body jsonb,
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz,
        CONSTRAINT chk_idempotency_status CHECK (status IN ('PROCESSING', 'COMPLETED')),
        CONSTRAINT chk_idempotency_completed_response CHECK (
          status <> 'COMPLETED' OR response_status IS NOT NULL
        )
      )
    `);

    await queryRunner.query('CREATE INDEX idx_orders_created_at ON orders (created_at)');
    await queryRunner.query('CREATE INDEX idx_orders_coupon_id ON orders (coupon_id)');
    await queryRunner.query('CREATE INDEX idx_order_items_product_id ON order_items (product_id)');
    await queryRunner.query('CREATE INDEX idx_coupons_status ON coupons (status)');
    await queryRunner.query(
      'CREATE INDEX idx_idempotency_records_expires_at ON idempotency_records (expires_at)',
    );
    await queryRunner.query('CREATE INDEX idx_carts_status ON carts (status)');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS idempotency_records');
    await queryRunner.query('DROP TABLE IF EXISTS order_items');
    await queryRunner.query(
      'ALTER TABLE coupons DROP CONSTRAINT IF EXISTS fk_coupons_redeemed_order',
    );
    await queryRunner.query('DROP TABLE IF EXISTS orders');
    await queryRunner.query('DROP TABLE IF EXISTS coupons');
    await queryRunner.query('DROP TABLE IF EXISTS cart_items');
    await queryRunner.query('DROP TABLE IF EXISTS carts');
    await queryRunner.query('DROP TABLE IF EXISTS products');
  }
}
