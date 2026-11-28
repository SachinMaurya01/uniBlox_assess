import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { ProductRepository } from '../../src/database/repositories/product.repository';
import { AppModule } from '../../src/app.module';

describe('ProductRepository (integration)', () => {
  let dataSource: DataSource;
  let productRepository: ProductRepository;
  let testModule: TestingModule;

  beforeAll(async () => {
    testModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const app = testModule.createNestApplication();
    await app.init();
    dataSource = app.get(DataSource);
    productRepository = new ProductRepository(dataSource);
  });

  afterAll(async () => {
    await testModule.close();
  });

  beforeEach(async () => {
    await dataSource.query(
      'TRUNCATE TABLE order_items, orders, coupons, cart_items, carts, idempotency_records, products RESTART IDENTITY CASCADE',
    );
  });

  it('should find all products', async () => {
    await productRepository.create({ name: 'Test Product', sku: 'TP-001', priceCents: 1000, inventory: 10 });
    const products = await productRepository.findAll();
    expect(products).toHaveLength(1);
    expect(products[0].name).toBe('Test Product');
  });

  it('should find product by SKU', async () => {
    await productRepository.create({ name: 'Test Product', sku: 'TP-001', priceCents: 1000, inventory: 10 });
    const product = await productRepository.findOneBySku('TP-001');
    expect(product).not.toBeNull();
    expect(product?.sku).toBe('TP-001');
  });

  it('should exist by SKU', async () => {
    await productRepository.create({ name: 'Test Product', sku: 'TP-001', priceCents: 1000, inventory: 10 });
    const exists = await productRepository.existsBySku('TP-001');
    expect(exists).toBe(true);
  });

  it('should not exist by SKU', async () => {
    const exists = await productRepository.existsBySku('NON-EXISTENT');
    expect(exists).toBe(false);
  });

  it('should create a product', async () => {
    const created = await productRepository.create({ name: 'New Product', sku: 'NP-001', priceCents: 500, inventory: 20 });
    expect(created.name).toBe('New Product');
    expect(created.sku).toBe('NP-001');
    expect(created.priceCents).toBe(500);
    expect(created.inventory).toBe(20);
  });

  it('should find product by ID', async () => {
    const created = await productRepository.create({ name: 'Test', sku: 'T-001', priceCents: 100, inventory: 5 });
    const found = await productRepository.findOneById(created.id);
    expect(found).not.toBeNull();
    expect(found?.name).toBe('Test');
  });
});