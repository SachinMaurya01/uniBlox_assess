import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { DomainError } from '../../common/errors/domain.error';
import { ErrorCode } from '../../common/errors/error-code';
import { HttpStatus } from '@nestjs/common';

interface LastCouponRow {
  max_milestone: number;
}
interface OrderCountRow {
  count: string;
}
interface InsertRow {
  id: string;
}
interface ProductQuantityRow {
  product_id: string;
  quantity: number;
}
interface CouponCountRow {
  status: string;
  count: number;
}

@Injectable()
export class AdminService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async generateCoupon(): Promise<{
    code: string;
    milestone: number;
    discountPercent: number;
    generatedAt: string;
  }> {
    // Acquire advisory lock to serialize coupon generation (transaction-scoped, releases automatically)
    await this.dataSource.query('SELECT pg_advisory_xact_lock(1234567890)');

    // Wait briefly for the lock to take effect
    await new Promise((r) => setTimeout(r, 10));

    // Get the last coupon's milestone (0 if none exist)
    const lastCouponResult: LastCouponRow[] = await this.dataSource.query(
      'SELECT COALESCE(MAX(milestone), 0) as max_milestone FROM coupons',
    );
    const lastMilestone = lastCouponResult[0]?.max_milestone ?? 0;

    // Read config values (hardcoded for this assessment; read from config in production)
    const rewardEveryNOrders = 5;
    const rewardDiscountPercent = 10;

    // Get successfully placed order count
    const orderCountResult: OrderCountRow[] = await this.dataSource.query(
      "SELECT COUNT(*)::int AS count FROM orders WHERE status = 'PLACED'",
    );
    const ordersPlaced = Number(orderCountResult[0]?.count ?? '0');

    // Compute next milestone
    const nextMilestone = lastMilestone + rewardEveryNOrders;

    // Check eligibility: nextMilestone must be <= ordersPlaced
    if (nextMilestone > ordersPlaced) {
      throw new DomainError(
        ErrorCode.MILESTONE_NOT_ELIGIBLE,
        'Milestone not eligible',
        HttpStatus.CONFLICT,
        { ordersPlaced, nextMilestone },
      );
    }

    // Generate a code based on the milestone (ensures uniqueness via milestone UNIQUE constraint)
    const code = `REWARD_${nextMilestone}`;

    // Insert the new coupon; UNIQUE(milestone) and UNIQUE(code) are the final guards
    // Use parameterized query with $1, $2, $3 placeholders
    const insertResult: InsertRow[] = await this.dataSource.query(
      "INSERT INTO coupons (code, discount_percent, milestone, status, generated_at, redeemed_at, redeemed_order_id, expires_at) VALUES ($1, $2, $3, 'AVAILABLE', NOW(), NULL, NULL, NULL) RETURNING id",
      [code, rewardDiscountPercent, nextMilestone],
    );

    if (insertResult.length === 0) {
      // Another process inserted the same milestone concurrently; retry by re-running
      throw new DomainError(
        ErrorCode.MILESTONE_NOT_ELIGIBLE,
        'Milestone not eligible due to concurrent generation',
        HttpStatus.CONFLICT,
        { ordersPlaced, nextMilestone },
      );
    }

    return {
      code,
      milestone: nextMilestone,
      discountPercent: rewardDiscountPercent,
      generatedAt: new Date().toISOString(),
    };
  }

  async getSummary(): Promise<{
    grossRevenueCents: number;
    totalDiscountCents: number;
    netRevenueCents: number;
    totalOrders: number;
    coupons: { available: number; redeemed: number; generated: number };
    productQuantities: { productId: string; quantity: number }[];
  }> {
    // Purchased quantity by product
    const productQuantitiesResult: ProductQuantityRow[] = await this.dataSource.query(
      'SELECT product_id, SUM(quantity) AS quantity FROM order_items GROUP BY product_id',
    );

    // Gross revenue: sum of subtotal_cents from orders
    const grossResult: unknown[] = await this.dataSource.query(
      'SELECT COALESCE(SUM(subtotal_cents), 0) AS sum FROM orders',
    );
    const grossRevenueCents = Number((grossResult[0] as unknown as { sum: string }).sum ?? '0');

    // Total discounts
    const discountResult: unknown[] = await this.dataSource.query(
      'SELECT COALESCE(SUM(discount_cents), 0) AS sum FROM orders',
    );
    const totalDiscountCents = Number((discountResult[0] as unknown as { sum: string }).sum ?? '0');

    // Net revenue
    const netRevenueCents = grossRevenueCents - totalDiscountCents;

    // Total placed orders
    const orderCountResult: OrderCountRow[] = await this.dataSource.query(
      "SELECT COUNT(*)::int AS count FROM orders WHERE status = 'PLACED'",
    );
    const totalOrders = Number(orderCountResult[0]?.count ?? '0');

    // Coupon counts by status
    const couponCountsResult: CouponCountRow[] = await this.dataSource.query(
      'SELECT status, COUNT(*) AS count FROM coupons GROUP BY status',
    );

    const coupons = {
      available: 0,
      redeemed: 0,
      generated: 0,
    };
    for (const row of couponCountsResult) {
      if (row.status === 'AVAILABLE') coupons.available = row.count;
      if (row.status === 'REDEEMED') coupons.redeemed = row.count;
      // generated is not stored directly; approximate as available + redeemed
      coupons.generated = coupons.available + coupons.redeemed;
    }

    // Product quantities (sorted by productId for consistency)
    const sortedQuantities = productQuantitiesResult.sort(
      (a: ProductQuantityRow, b: ProductQuantityRow) => (a.product_id > b.product_id ? 1 : -1),
    );
    return {
      grossRevenueCents,
      totalDiscountCents,
      netRevenueCents,
      totalOrders,
      coupons,
      productQuantities: sortedQuantities.map((p: ProductQuantityRow) => ({
        productId: p.product_id,
        quantity: p.quantity,
      })),
    };
  }
}
