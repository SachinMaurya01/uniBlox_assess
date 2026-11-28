import { Test } from '@nestjs/testing';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { CartView } from '../../src/modules/carts/cart.view';
import { Coupon, CouponStatus } from '../../src/database/entities/coupon.entity';
import { Product } from '../../src/database/entities/product.entity';

export interface TestContext {
  app: NestFastifyApplication;
  dataSource: DataSource;
}

export interface ProductOverrides {
  name?: string;
  sku?: string;
  priceCents?: number;
  inventory?: number;
}

export interface CouponOverrides {
  code?: string;
  discountPercent?: number;
  milestone?: number;
  expiresAt?: Date | null;
}

let milestoneCounter = 1;

export const createTestApp = async (): Promise<TestContext> => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter({ skipMiddie: true }),
  );
  await configureApp(app, { enableShutdownHooks: false });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();

  return { app, dataSource: app.get(DataSource) };
};

export const resetDatabase = async (dataSource: DataSource): Promise<void> => {
  await dataSource.query(
    'TRUNCATE TABLE order_items, orders, coupons, cart_items, carts, idempotency_records, products RESTART IDENTITY CASCADE',
  );
};

export const createProduct = (
  dataSource: DataSource,
  overrides: ProductOverrides = {},
): Promise<Product> => {
  const repository = dataSource.getRepository(Product);
  return repository.save(
    repository.create({
      name: overrides.name ?? 'Test Product',
      sku: overrides.sku ?? `SKU-${randomUUID()}`,
      priceCents: overrides.priceCents ?? 1000,
      inventory: overrides.inventory ?? 10,
    }),
  );
};

export const setProductPrice = async (
  dataSource: DataSource,
  productId: string,
  priceCents: number,
): Promise<void> => {
  await dataSource.getRepository(Product).update(productId, { priceCents });
};

export const createCoupon = (
  dataSource: DataSource,
  overrides: CouponOverrides = {},
): Promise<Coupon> => {
  const repository = dataSource.getRepository(Coupon);
  return repository.save(
    repository.create({
      code: overrides.code ?? `CPN-${randomUUID()}`,
      discountPercent: overrides.discountPercent ?? 10,
      milestone: overrides.milestone ?? milestoneCounter++,
      status: CouponStatus.AVAILABLE,
      generatedAt: new Date(),
      redeemedAt: null,
      redeemedOrderId: null,
      expiresAt: overrides.expiresAt ?? null,
    }),
  );
};

export const idempotencyKey = (): string => `idem-${randomUUID()}`;

export const createCart = async (app: NestFastifyApplication): Promise<CartView> => {
  const response = await request(app.getHttpServer()).post('/api/v1/carts').expect(201);
  return response.body as CartView;
};

export const addCartItem = (
  app: NestFastifyApplication,
  cartId: string,
  productId: string,
  quantity: number,
) =>
  request(app.getHttpServer())
    .post(`/api/v1/carts/${cartId}/items`)
    .send({ productId, quantity });

export const checkout = (
  app: NestFastifyApplication,
  cartId: string,
  key: string,
  body: Record<string, unknown> = {},
) =>
  request(app.getHttpServer())
    .post('/api/v1/checkout')
    .set('Idempotency-Key', key)
    .send({ cartId, ...body });
