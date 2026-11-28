import { Repository, DataSource } from 'typeorm';
import { OrderItem } from '../entities/order-item.entity';

export class OrderItemRepository {
  private repository: Repository<OrderItem>;

  constructor(dataSource: DataSource) {
    this.repository = dataSource.getRepository(OrderItem);
  }

  async findByOrderId(orderId: string): Promise<OrderItem[]> {
    return this.repository.find({ where: { orderId } });
  }

  async findByOrderAndProduct(orderId: string, productId: string): Promise<OrderItem | null> {
    return this.repository.findOneBy({ orderId, productId });
  }

  async create(orderItem: Partial<OrderItem>): Promise<OrderItem> {
    return this.repository.save(this.repository.create(orderItem));
  }

  async save(orderItem: OrderItem): Promise<OrderItem> {
    return this.repository.save(orderItem);
  }

  async remove(id: string): Promise<void> {
    await this.repository.delete(id);
  }

  async existsByOrderAndProduct(orderId: string, productId: string): Promise<boolean> {
    const count = await this.repository.countBy({ orderId, productId });
    return count > 0;
  }
}
