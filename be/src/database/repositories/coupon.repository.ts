import { Repository, DataSource } from 'typeorm';
import { Coupon, CouponStatus } from '../entities/coupon.entity';

export class CouponRepository {
  private repository: Repository<Coupon>;

  constructor(dataSource: DataSource) {
    this.repository = dataSource.getRepository(Coupon);
  }

  async findAvailableCoupon(milestone: number): Promise<Coupon | null> {
    return this.repository.findOne({
      where: { milestone, status: CouponStatus.AVAILABLE },
    });
  }

  async findByCode(code: string): Promise<Coupon | null> {
    return this.repository.findOneBy({ code });
  }

  async findRedeemedByOrder(orderId: string): Promise<Coupon | null> {
    return this.repository.findOne({
      where: { redeemedOrderId: orderId, status: CouponStatus.REDEEMED },
    });
  }

  async create(coupon: Partial<Coupon>): Promise<Coupon> {
    return this.repository.save(this.repository.create(coupon));
  }

  async save(coupon: Coupon): Promise<Coupon> {
    return this.repository.save(coupon);
  }

  async updateStatus(
    couponId: string,
    status: Coupon['status'],
    redeemedAt?: Date,
    redeemedOrderId?: string,
  ): Promise<Coupon | null> {
    await this.repository.update(couponId, { status, redeemedAt, redeemedOrderId });
    return this.findByCode((await this.repository.findOneBy({ id: couponId }))?.code ?? '');
  }
}
