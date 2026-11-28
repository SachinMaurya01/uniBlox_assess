import 'reflect-metadata';
import dataSource from '../data-source';
import { Product } from '../../database/entities/product.entity';

const products: Pick<Product, 'name' | 'sku' | 'priceCents' | 'inventory'>[] = [
  { name: 'Wireless Mouse', sku: 'WM-001', priceCents: 2499, inventory: 100 },
  { name: 'Mechanical Keyboard', sku: 'MK-002', priceCents: 8999, inventory: 50 },
  { name: 'USB-C Hub', sku: 'UH-003', priceCents: 4999, inventory: 25 },
  { name: 'Laptop Stand', sku: 'LS-004', priceCents: 3499, inventory: 10 },
  { name: 'Limited Edition Mug', sku: 'LM-005', priceCents: 1599, inventory: 3 },
];

async function seed(): Promise<void> {
  await dataSource.initialize();

  try {
    await dataSource.getRepository(Product).upsert(products, ['sku']);
    console.log(`Seeded ${products.length} products`);
  } finally {
    await dataSource.destroy();
  }
}

void seed().catch((error: unknown) => {
  console.error('Seeding failed', error);
  process.exit(1);
});
