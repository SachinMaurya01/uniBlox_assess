import { Repository, DataSource } from 'typeorm';
import { CartItem } from '../entities/cart-item.entity';

export class CartItemRepository {
  private repository: Repository<CartItem>;

  constructor(dataSource: DataSource) {
    this.repository = dataSource.getRepository(CartItem);
  }

  async findByCartAndProduct(cartId: string, productId: string): Promise<CartItem | null> {
    return this.repository.findOneBy({ cartId, productId });
  }

  async findByCart(cartId: string): Promise<CartItem[]> {
    return this.repository.find({ where: { cartId } });
  }

  async create(cartItem: Partial<CartItem>): Promise<CartItem> {
    return this.repository.save(this.repository.create(cartItem));
  }

  async save(cartItem: CartItem): Promise<CartItem> {
    return this.repository.save(cartItem);
  }

  async remove(id: string): Promise<void> {
    await this.repository.delete(id);
  }

  async existsByCartAndProduct(cartId: string, productId: string): Promise<boolean> {
    const count = await this.repository.countBy({ cartId, productId });
    return count > 0;
  }
}
