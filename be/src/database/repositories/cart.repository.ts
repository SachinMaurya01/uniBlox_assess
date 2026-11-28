import { Repository, DataSource } from 'typeorm';
import { Cart } from '../entities/cart.entity';

export class CartRepository {
  private repository: Repository<Cart>;

  constructor(dataSource: DataSource) {
    this.repository = dataSource.getRepository(Cart);
  }

  async findActiveCart(cartId: string): Promise<Cart | null> {
    return this.repository.findOneBy({ id: cartId, status: CartStatus.ACTIVE });
  }

  async findById(cartId: string): Promise<Cart | null> {
    return this.repository.findOneBy({ id: cartId });
  }

  async create(cart: Partial<Cart>): Promise<Cart> {
    return this.repository.save(this.repository.create(cart));
  }

  async save(cart: Cart): Promise<Cart> {
    return this.repository.save(cart);
  }

  async updateStatus(cartId: string, status: Cart['status']): Promise<Cart | null> {
    await this.repository.update(cartId, { status });
    return this.findById(cartId);
  }
}

export enum CartStatus {
  ACTIVE = 'ACTIVE',
  CHECKED_OUT = 'CHECKED_OUT',
}
