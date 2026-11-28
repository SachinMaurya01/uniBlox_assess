import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

export enum CouponStatus {
  AVAILABLE = 'AVAILABLE',
  REDEEMED = 'REDEEMED',
}

@Entity({ name: 'coupons' })
export class Coupon {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 64, unique: true })
  code!: string;

  @Column({ name: 'discount_percent', type: 'integer' })
  discountPercent!: number;

  @Column({ type: 'integer', unique: true })
  milestone!: number;

  @Column({ type: 'varchar', length: 20, default: CouponStatus.AVAILABLE })
  status!: CouponStatus;

  @Column({ name: 'generated_at', type: 'timestamptz' })
  generatedAt!: Date;

  @Column({ name: 'redeemed_at', type: 'timestamptz', nullable: true })
  redeemedAt!: Date | null;

  @Column({ name: 'redeemed_order_id', type: 'uuid', nullable: true })
  redeemedOrderId!: string | null;

  @Column({ name: 'expires_at', type: 'timestamptz', nullable: true })
  expiresAt!: Date | null;
}
