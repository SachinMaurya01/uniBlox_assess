import { Repository, DataSource } from 'typeorm';
import { Order, OrderStatus } from '../entities/order.entity';

export class OrderRepository {
  private repository: Repository<Order>;

  constructor(dataSource: DataSource) {
    this.repository = dataSource.getRepository(Order);
  }

  async findByCartId(cartId: string): Promise<Order | null> {
    return this.repository.findOneBy({ cartId });
  }

  async findById(id: string): Promise<Order | null> {
    return this.repository.findOneBy({ id });
  }

  async findPlacedOrders(): Promise<Order[]> {
    return this.repository.find({ where: { status: OrderStatus.PLACED } });
  }

  async create(order: Partial<Order>): Promise<Order> {
    return this.repository.save(this.repository.create(order));
  }

  async save(order: Order): Promise<Order> {
    return this.repository.save(order);
  }

  async updateStatus(id: string, status: Order['status']): Promise<Order | null> {
    await this.repository.update(id, { status });
    return this.findById(id);
  }

  async countByStatus(status: Order['status']): Promise<number> {
    return this.repository.count({ where: { status } });
  }
}
