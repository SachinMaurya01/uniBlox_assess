import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { DomainError } from '../../common/errors/domain.error';
import { ErrorCode } from '../../common/errors/error-code';
import { Order } from '../../database/entities/order.entity';
import { OrderItem } from '../../database/entities/order-item.entity';
import { OrderView, toOrderView } from './order.view';

@Injectable()
export class OrdersService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async getById(orderId: string): Promise<OrderView> {
    const order = await this.dataSource.getRepository(Order).findOne({ where: { id: orderId } });
    if (!order) {
      throw new DomainError(ErrorCode.ORDER_NOT_FOUND, 'Order not found', HttpStatus.NOT_FOUND);
    }

    const items = await this.dataSource.getRepository(OrderItem).find({
      where: { orderId },
      order: { productName: 'ASC' },
    });

    return toOrderView(order, items);
  }
}
