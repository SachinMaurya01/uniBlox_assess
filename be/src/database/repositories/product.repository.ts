import { Repository, DataSource } from 'typeorm';
import { Product } from '../entities/product.entity';

export class ProductRepository {
  private repository: Repository<Product>;

  constructor(dataSource: DataSource) {
    this.repository = dataSource.getRepository(Product);
  }

  async findAll(): Promise<Product[]> {
    return this.repository.find({
      order: { name: 'ASC' },
    });
  }

  async findOneById(id: string): Promise<Product | null> {
    return this.repository.findOneBy({ id });
  }

  async findOneBySku(sku: string): Promise<Product | null> {
    return this.repository.findOneBy({ sku });
  }

  async create(product: Partial<Product>): Promise<Product> {
    return this.repository.save(this.repository.create(product));
  }

  async save(product: Product): Promise<Product> {
    return this.repository.save(product);
  }

  async remove(id: string): Promise<void> {
    await this.repository.delete(id);
  }

  async existsBySku(sku: string): Promise<boolean> {
    const count = await this.repository.countBy({ sku });
    return count > 0;
  }
}
