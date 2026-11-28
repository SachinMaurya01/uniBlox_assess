import request from 'supertest';
import { CartView } from '../../src/modules/carts/cart.view';
import { OrderView } from '../../src/modules/orders/order.view';
import { Coupon, CouponStatus } from '../../src/database/entities/coupon.entity';
import { Order } from '../../src/database/entities/order.entity';
import { Product } from '../../src/database/entities/product.entity';
import {
  addCartItem,
  checkout,
  createCart,
  createCoupon,
  createProduct,
  createTestApp,
  idempotencyKey,
  resetDatabase,
  setProductPrice,
  TestContext,
} from '../helpers/test-app';

describe('Checkout (e2e)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.dataSource);
  });

  const api = () => request(ctx.app.getHttpServer());

  const setupCart = async (productId: string, quantity: number): Promise<CartView> => {
    const cart = await createCart(ctx.app);
    await addCartItem(ctx.app, cart.id, productId, quantity).expect(201);
    return cart;
  };

  const inventoryOf = async (productId: string): Promise<number> => {
    const product = await ctx.dataSource.getRepository(Product).findOneByOrFail({ id: productId });
    return product.inventory;
  };

  it('places an order, snapshots lines, and decrements inventory once', async () => {
    const product = await createProduct(ctx.dataSource, { priceCents: 1000, inventory: 10 });
    const cart = await setupCart(product.id, 3);

    const response = await checkout(ctx.app, cart.id, idempotencyKey()).expect(201);
    const order = response.body as OrderView;

    expect(order).toMatchObject({
      cartId: cart.id,
      status: 'PLACED',
      subtotalCents: 3000,
      discountCents: 0,
      totalCents: 3000,
      coupon: null,
    });
    expect(order.items[0]).toMatchObject({
      productId: product.id,
      productName: product.name,
      unitPriceCents: 1000,
      quantity: 3,
      lineTotalCents: 3000,
    });

    expect(await inventoryOf(product.id)).toBe(7);

    const retrieved = await api().get(`/api/v1/orders/${order.id}`).expect(200);
    expect((retrieved.body as OrderView).id).toBe(order.id);

    const cartAfter = await api().get(`/api/v1/carts/${cart.id}`).expect(200);
    expect((cartAfter.body as CartView).status).toBe('CHECKED_OUT');
  });

  it('keeps order lines immutable after product changes', async () => {
    const product = await createProduct(ctx.dataSource, { priceCents: 1000, inventory: 5 });
    const cart = await setupCart(product.id, 1);

    const created = await checkout(ctx.app, cart.id, idempotencyKey()).expect(201);
    const orderId = (created.body as OrderView).id;

    await ctx.dataSource.getRepository(Product).update(product.id, {
      name: 'Renamed Product',
      priceCents: 9999,
    });

    const retrieved = await api().get(`/api/v1/orders/${orderId}`).expect(200);
    const order = retrieved.body as OrderView;

    expect(order.items[0].productName).toBe(product.name);
    expect(order.items[0].unitPriceCents).toBe(1000);
    expect(order.totalCents).toBe(1000);
  });

  it('replays a retried checkout without creating a second order', async () => {
    const product = await createProduct(ctx.dataSource, { priceCents: 1000, inventory: 10 });
    const cart = await setupCart(product.id, 2);
    const key = idempotencyKey();

    const first = await checkout(ctx.app, cart.id, key).expect(201);
    const second = await checkout(ctx.app, cart.id, key).expect(201);

    expect(second.headers['idempotent-replayed']).toBe('true');
    expect((second.body as OrderView).id).toBe((first.body as OrderView).id);
    expect(await ctx.dataSource.getRepository(Order).count()).toBe(1);
    expect(await inventoryOf(product.id)).toBe(8);
  });

  it('requires an idempotency key with a bounded length', async () => {
    const product = await createProduct(ctx.dataSource);
    const cart = await setupCart(product.id, 1);

    const missing = await api().post('/api/v1/checkout').send({ cartId: cart.id }).expect(400);
    expect(missing.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');

    const tooShort = await api()
      .post('/api/v1/checkout')
      .set('Idempotency-Key', 'short')
      .send({ cartId: cart.id })
      .expect(400);
    expect(tooShort.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects reuse of an idempotency key with a different request', async () => {
    const product = await createProduct(ctx.dataSource, { inventory: 10 });
    const firstCart = await setupCart(product.id, 1);
    const key = idempotencyKey();

    await checkout(ctx.app, firstCart.id, key).expect(201);

    const secondCart = await setupCart(product.id, 1);
    const response = await checkout(ctx.app, secondCart.id, key).expect(409);

    expect(response.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await ctx.dataSource.getRepository(Order).count()).toBe(1);
  });

  it('returns the existing order id when a cart is checked out again with a new key', async () => {
    const product = await createProduct(ctx.dataSource);
    const cart = await setupCart(product.id, 1);

    const first = await checkout(ctx.app, cart.id, idempotencyKey()).expect(201);
    const orderId = (first.body as OrderView).id;

    const second = await checkout(ctx.app, cart.id, idempotencyKey()).expect(409);

    expect(second.body.error.code).toBe('CART_ALREADY_CHECKED_OUT');
    expect(second.body.error.details).toMatchObject({ orderId });
    expect(await ctx.dataSource.getRepository(Order).count()).toBe(1);
  });

  it('rejects an empty cart', async () => {
    const cart = await createCart(ctx.app);

    const response = await checkout(ctx.app, cart.id, idempotencyKey()).expect(422);

    expect(response.body.error.code).toBe('CART_EMPTY');
  });

  it('rejects price changes unless explicitly accepted', async () => {
    const product = await createProduct(ctx.dataSource, { priceCents: 1000, inventory: 10 });
    const cart = await setupCart(product.id, 2);

    await setProductPrice(ctx.dataSource, product.id, 1200);

    const rejected = await checkout(ctx.app, cart.id, idempotencyKey()).expect(409);
    expect(rejected.body.error.code).toBe('PRICE_CHANGED');
    expect(rejected.body.error.details.items[0]).toMatchObject({
      productId: product.id,
      cartUnitPriceCents: 1000,
      currentUnitPriceCents: 1200,
    });
    expect(await inventoryOf(product.id)).toBe(10);

    const cartAfterRejection = await api().get(`/api/v1/carts/${cart.id}`).expect(200);
    expect((cartAfterRejection.body as CartView).status).toBe('ACTIVE');

    const accepted = await checkout(ctx.app, cart.id, idempotencyKey(), {
      acceptPriceChanges: true,
    }).expect(201);
    const order = accepted.body as OrderView;

    expect(order.subtotalCents).toBe(2400);
    expect(order.items[0].unitPriceCents).toBe(1200);
    expect(await inventoryOf(product.id)).toBe(8);
  });

  it('prevents overselling when different carts compete for limited inventory', async () => {
    const product = await createProduct(ctx.dataSource, { priceCents: 1000, inventory: 3 });
    const cartA = await setupCart(product.id, 2);
    const cartB = await setupCart(product.id, 2);

    const [first, second] = await Promise.all([
      checkout(ctx.app, cartA.id, idempotencyKey()),
      checkout(ctx.app, cartB.id, idempotencyKey()),
    ]);

    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([201, 409]);

    const failed = first.status === 409 ? first : second;
    expect(failed.body.error.code).toBe('INSUFFICIENT_INVENTORY');
    expect(await inventoryOf(product.id)).toBe(1);
    expect(await ctx.dataSource.getRepository(Order).count()).toBe(1);
  });

  it('allows only one order for competing checkouts of the same cart', async () => {
    const product = await createProduct(ctx.dataSource, { priceCents: 1000, inventory: 10 });
    const cart = await setupCart(product.id, 2);

    const [first, second] = await Promise.all([
      checkout(ctx.app, cart.id, idempotencyKey()),
      checkout(ctx.app, cart.id, idempotencyKey()),
    ]);

    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([201, 409]);

    const failed = first.status === 409 ? first : second;
    expect(['CART_ALREADY_CHECKED_OUT', 'CHECKOUT_IN_PROGRESS']).toContain(
      failed.body.error.code,
    );
    expect(await ctx.dataSource.getRepository(Order).count()).toBe(1);
    expect(await inventoryOf(product.id)).toBe(8);
  });

  it('applies a coupon once and rejects a second redemption', async () => {
    const product = await createProduct(ctx.dataSource, { priceCents: 1000, inventory: 10 });
    const coupon = await createCoupon(ctx.dataSource, { discountPercent: 10 });
    const cart = await setupCart(product.id, 2);

    const response = await checkout(ctx.app, cart.id, idempotencyKey(), {
      couponCode: coupon.code,
    }).expect(201);
    const order = response.body as OrderView;

    expect(order).toMatchObject({
      subtotalCents: 2000,
      discountCents: 200,
      totalCents: 1800,
      coupon: { id: coupon.id, code: coupon.code, discountPercent: 10 },
    });

    const redeemed = await ctx.dataSource
      .getRepository(Coupon)
      .findOneByOrFail({ id: coupon.id });
    expect(redeemed.status).toBe(CouponStatus.REDEEMED);
    expect(redeemed.redeemedOrderId).toBe(order.id);

    const secondCart = await setupCart(product.id, 1);
    const second = await checkout(ctx.app, secondCart.id, idempotencyKey(), {
      couponCode: coupon.code,
    }).expect(409);
    expect(second.body.error.code).toBe('COUPON_ALREADY_REDEEMED');
  });

  it('does not consume a coupon when checkout fails', async () => {
    const product = await createProduct(ctx.dataSource, { priceCents: 1000, inventory: 10 });
    const coupon = await createCoupon(ctx.dataSource, { discountPercent: 20 });
    const cart = await setupCart(product.id, 2);

    await setProductPrice(ctx.dataSource, product.id, 1200);

    const failed = await checkout(ctx.app, cart.id, idempotencyKey(), {
      couponCode: coupon.code,
    }).expect(409);
    expect(failed.body.error.code).toBe('PRICE_CHANGED');

    const stillAvailable = await ctx.dataSource
      .getRepository(Coupon)
      .findOneByOrFail({ id: coupon.id });
    expect(stillAvailable.status).toBe(CouponStatus.AVAILABLE);

    const accepted = await checkout(ctx.app, cart.id, idempotencyKey(), {
      couponCode: coupon.code,
      acceptPriceChanges: true,
    }).expect(201);
    const order = accepted.body as OrderView;

    expect(order).toMatchObject({
      subtotalCents: 2400,
      discountCents: 480,
      totalCents: 1920,
    });
  });
});
