import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Product } from '../../database/entities/product.entity';

export interface ProductView {
  id: string;
  name: string;
  sku: string;
  priceCents: number;
  inventory: number;
  createdAt: string;
  updatedAt: string;
}

const toProductView = (product: Product): ProductView => ({
  id: product.id,
  name: product.name,
  sku: product.sku,
  priceCents: product.priceCents,
  inventory: product.inventory,
  createdAt: product.createdAt.toISOString(),
  updatedAt: product.updatedAt.toISOString(),
});

@Injectable()
export class ProductsService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async list(): Promise<{ products: ProductView[] }> {
    const products = await this.dataSource.getRepository(Product).find({
      order: { name: 'ASC' },
    });

    return { products: products.map(toProductView) };
  }
}
