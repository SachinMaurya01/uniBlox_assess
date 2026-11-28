import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { DomainError } from '../../common/errors/domain.error';
import { ErrorCode } from '../../common/errors/error-code';
import { ConfigService } from '@nestjs/config';
import { RewardsConfig } from '../../config/configuration';

@Injectable()
export class AdminService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
  ) {}

  async generateCoupon() {
    const config = this.configService.get<RewardsConfig>('rewards');
    if (!config) {
      throw new DomainError(ErrorCode.VALIDATION_ERROR, 'Rewards config not found', 400);
    }
    const lastMilestone =
      (
        await this.dataSource.query(
          'SELECT COALESCE(MAX(milestone), 0) as max_milestone FROM coupons',
        )
      ).pop()?.max_milestone ?? 0;
    const rewardEveryNOrders = config.everyNOrders;
    const rewardDiscountPercent = config.discountPercent;
    const ordersPlaced =
      (
        await this.dataSource.query(
          "SELECT COUNT(*)::int AS count FROM orders WHERE status = 'PLACED'",
        )
      ).pop()?.count ?? '0';
    const nextMilestone = Number(lastMilestone) + rewardEveryNOrders;
    if (nextMilestone > Number(ordersPlaced)) {
      throw new DomainError(ErrorCode.MILESTONE_NOT_ELIGIBLE, 'Milestone not eligible', 409, {
        ordersPlaced: Number(ordersPlaced),
        nextMilestone,
      });
    }
    const code = `REWARD_${nextMilestone}`;
    await this.dataSource.query(
      "INSERT INTO coupons (code, discount_percent, milestone, status, generated_at, redeemed_at, redeemed_order_id, expires_at) VALUES ($1, $2, $3, 'AVAILABLE', NOW(), NULL, NULL, NULL) RETURNING id",
      [code, rewardDiscountPercent, nextMilestone],
    );
    return {
      code,
      milestone: nextMilestone,
      discountPercent: rewardDiscountPercent,
      generatedAt: new Date().toISOString(),
    };
  }

  async getSummary() {
    const productQuantitiesResult = await this.dataSource.query(
      'SELECT product_id, SUM(quantity) AS quantity FROM order_items GROUP BY product_id',
    );
    const grossResult = await this.dataSource.query(
      'SELECT COALESCE(SUM(subtotal_cents), 0) AS sum FROM orders',
    );
    const grossRevenueCents = Number((grossResult[0] as unknown as { sum: string }).sum ?? '0');
    const discountResult = await this.dataSource.query(
      'SELECT COALESCE(SUM(discount_cents), 0) AS sum FROM orders',
    );
    const totalDiscountCents = Number((discountResult[0] as unknown as { sum: string }).sum ?? '0');
    const netRevenueCents = grossRevenueCents - totalDiscountCents;
    const orderCountResult = await this.dataSource.query(
      "SELECT COUNT(*)::int AS count FROM orders WHERE status = 'PLACED'",
    );
    const totalOrders = Number(orderCountResult[0]?.count ?? '0');
    const couponCountsResult = await this.dataSource.query(
      'SELECT status, COUNT(*) AS count FROM coupons GROUP BY status',
    );
    const coupons = { available: 0, redeemed: 0, generated: 0 };
    for (const row of couponCountsResult) {
      if (row.status === 'AVAILABLE') coupons.available = row.count;
      if (row.status === 'REDEEMED') coupons.redeemed = row.count;
      coupons.generated = coupons.available + coupons.redeemed;
    }
    const sortedQuantities = productQuantitiesResult.sort((a: number, b: number) =>
      a > b ? 1 : -1,
    );
    return {
      grossRevenueCents,
      totalDiscountCents,
      netRevenueCents,
      totalOrders,
      coupons,
      productQuantities: sortedQuantities.map((p: { product_id: string; quantity: number }) => ({
        productId: p.product_id,
        quantity: p.quantity,
      })),
    };
  }
}
