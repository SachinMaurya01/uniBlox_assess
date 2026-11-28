import { Order } from '../../database/entities/order.entity';
import { OrderItem } from '../../database/entities/order-item.entity';

export interface OrderCouponView {
  id: string;
  code: string;
  discountPercent: number;
}

export interface OrderItemView {
  productId: string;
  productName: string;
  unitPriceCents: number;
  quantity: number;
  lineTotalCents: number;
}

export interface OrderView {
  id: string;
  cartId: string;
  status: Order['status'];
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  coupon: OrderCouponView | null;
  items: OrderItemView[];
  createdAt: string;
}

export const toOrderView = (order: Order, items: OrderItem[]): OrderView => ({
  id: order.id,
  cartId: order.cartId,
  status: order.status,
  subtotalCents: order.subtotalCents,
  discountCents: order.discountCents,
  totalCents: order.totalCents,
  coupon:
    order.couponId && order.couponCode && order.couponDiscountPercent
      ? {
          id: order.couponId,
          code: order.couponCode,
          discountPercent: order.couponDiscountPercent,
        }
      : null,
  items: items.map((item) => ({
    productId: item.productId,
    productName: item.productName,
    unitPriceCents: item.unitPriceCents,
    quantity: item.quantity,
    lineTotalCents: item.lineTotalCents,
  })),
  createdAt: order.createdAt.toISOString(),
});
