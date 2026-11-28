import request from 'supertest';
import { CartView } from '../../src/modules/carts/cart.view';
import {
  addCartItem,
  checkout,
  createCart,
  createProduct,
  createTestApp,
  idempotencyKey,
  resetDatabase,
  setProductPrice,
  TestContext,
} from '../helpers/test-app';

describe('Carts (e2e)', () => {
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

  it('supports the cart lifecycle', async () => {
    const product = await createProduct(ctx.dataSource, { priceCents: 1500, inventory: 5 });
    const cart = await createCart(ctx.app);

    expect(cart.items).toEqual([]);
    expect(cart.status).toBe('ACTIVE');

    const added = await api()
      .post(`/api/v1/carts/${cart.id}/items`)
      .send({ productId: product.id, quantity: 2 })
      .expect(201);

    const addedBody = added.body as CartView;
    expect(addedBody.items).toHaveLength(1);
    expect(addedBody.items[0]).toMatchObject({
      productId: product.id,
      productName: product.name,
      quantity: 2,
      unitPriceCents: 1500,
      currentPriceCents: 1500,
      priceChanged: false,
      lineTotalCents: 3000,
    });
    expect(addedBody.subtotalCents).toBe(3000);

    const itemId = addedBody.items[0].id;
    const updated = await api()
      .patch(`/api/v1/carts/${cart.id}/items/${itemId}`)
      .send({ quantity: 3 })
      .expect(200);

    expect((updated.body as CartView).items[0].quantity).toBe(3);
    expect((updated.body as CartView).subtotalCents).toBe(4500);

    const removed = await api()
      .delete(`/api/v1/carts/${cart.id}/items/${itemId}`)
      .expect(200);

    expect((removed.body as CartView).items).toHaveLength(0);
    expect((removed.body as CartView).subtotalCents).toBe(0);
  });

  it('increments the quantity of an existing product without changing the snapshot price', async () => {
    const product = await createProduct(ctx.dataSource, { priceCents: 1000, inventory: 10 });
    const cart = await createCart(ctx.app);

    await addCartItem(ctx.app, cart.id, product.id, 2).expect(201);
    await setProductPrice(ctx.dataSource, product.id, 1200);

    const added = await addCartItem(ctx.app, cart.id, product.id, 1).expect(201);
    const body = added.body as CartView;

    expect(body.items).toHaveLength(1);
    expect(body.items[0].quantity).toBe(3);
    expect(body.items[0].unitPriceCents).toBe(1000);
    expect(body.items[0].currentPriceCents).toBe(1200);
    expect(body.items[0].priceChanged).toBe(true);
  });

  it('exposes price changes in the cart view', async () => {
    const product = await createProduct(ctx.dataSource, { priceCents: 1000, inventory: 10 });
    const cart = await createCart(ctx.app);
    await addCartItem(ctx.app, cart.id, product.id, 2).expect(201);

    await setProductPrice(ctx.dataSource, product.id, 1300);

    const response = await api().get(`/api/v1/carts/${cart.id}`).expect(200);
    const body = response.body as CartView;

    expect(body.priceChanged).toBe(true);
    expect(body.subtotalCents).toBe(2000);
    expect(body.currentSubtotalCents).toBe(2600);
    expect(body.items[0].unitPriceCents).toBe(1000);
    expect(body.items[0].currentPriceCents).toBe(1300);
  });

  it('rejects unknown products', async () => {
    const cart = await createCart(ctx.app);

    const response = await api()
      .post(`/api/v1/carts/${cart.id}/items`)
      .send({ productId: '00000000-0000-4000-8000-000000000000', quantity: 1 })
      .expect(404);

    expect(response.body.error.code).toBe('PRODUCT_NOT_FOUND');
  });

  it('rejects non-positive and non-integer quantities', async () => {
    const product = await createProduct(ctx.dataSource);
    const cart = await createCart(ctx.app);

    const zero = await addCartItem(ctx.app, cart.id, product.id, 0).expect(400);
    expect(zero.body.error.code).toBe('INVALID_QUANTITY');

    const fractional = await addCartItem(ctx.app, cart.id, product.id, 1.5).expect(400);
    expect(fractional.body.error.code).toBe('INVALID_QUANTITY');
  });

  it('rejects quantities above available inventory', async () => {
    const product = await createProduct(ctx.dataSource, { inventory: 2 });
    const cart = await createCart(ctx.app);

    const response = await addCartItem(ctx.app, cart.id, product.id, 3).expect(409);

    expect(response.body.error.code).toBe('INSUFFICIENT_INVENTORY');
    expect(response.body.error.details).toMatchObject({
      productId: product.id,
      requested: 3,
      available: 2,
    });
  });

  it('rejects missing carts and cart items', async () => {
    const missingCartId = '00000000-0000-4000-8000-000000000001';

    const missingCart = await api().get(`/api/v1/carts/${missingCartId}`).expect(404);
    expect(missingCart.body.error.code).toBe('CART_NOT_FOUND');

    const cart = await createCart(ctx.app);
    const missingItem = await api()
      .patch(`/api/v1/carts/${cart.id}/items/${missingCartId}`)
      .send({ quantity: 1 })
      .expect(404);
    expect(missingItem.body.error.code).toBe('CART_ITEM_NOT_FOUND');
  });

  it('rejects mutations on a checked-out cart', async () => {
    const product = await createProduct(ctx.dataSource, { priceCents: 1000, inventory: 5 });
    const cart = await createCart(ctx.app);
    await addCartItem(ctx.app, cart.id, product.id, 1).expect(201);

    const order = await checkout(ctx.app, cart.id, idempotencyKey()).expect(201);

    const response = await addCartItem(ctx.app, cart.id, product.id, 1).expect(409);

    expect(response.body.error.code).toBe('CART_ALREADY_CHECKED_OUT');
    expect(response.body.error.details).toMatchObject({ orderId: order.body.id });
  });
});
