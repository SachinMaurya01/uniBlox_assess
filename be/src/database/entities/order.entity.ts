import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { bigintTransformer } from '../../common/transformers/bigint.transformer';

export enum OrderStatus {
  PLACED = 'PLACED',
}

@Entity({ name: 'orders' })
export class Order {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'cart_id', type: 'uuid', unique: true })
  cartId!: string;

  @Column({ type: 'varchar', length: 20, default: OrderStatus.PLACED })
  status!: OrderStatus;

  @Column({ name: 'subtotal_cents', type: 'bigint', transformer: bigintTransformer })
  subtotalCents!: number;

  @Column({ name: 'discount_cents', type: 'bigint', transformer: bigintTransformer })
  discountCents!: number;

  @Column({ name: 'total_cents', type: 'bigint', transformer: bigintTransformer })
  totalCents!: number;

  @Column({ name: 'coupon_id', type: 'uuid', nullable: true })
  couponId!: string | null;

  @Column({ name: 'coupon_code', type: 'varchar', length: 64, nullable: true })
  couponCode!: string | null;

  @Column({ name: 'coupon_discount_percent', type: 'integer', nullable: true })
  couponDiscountPercent!: number | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
