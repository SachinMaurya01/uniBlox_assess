import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { OrderView } from './order.view';
import { OrdersService } from './orders.service';

@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string): Promise<OrderView> {
    return this.ordersService.getById(id);
  }
}
