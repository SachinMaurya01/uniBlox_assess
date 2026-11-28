import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { DataSource, EntityManager, In } from 'typeorm';
import { DomainError } from '../../common/errors/domain.error';
import { ErrorCode } from '../../common/errors/error-code';
import {
  calculateDiscountCents,
  calculateLineTotalCents,
  calculateTotalCents,
  sumCents,
} from '../../common/utils/money';
import { hashRequest } from '../../common/utils/request-hash';
import { CartItem } from '../../database/entities/cart-item.entity';
import { Cart, CartStatus } from '../../database/entities/cart.entity';
import { Coupon, CouponStatus } from '../../database/entities/coupon.entity';
import { IdempotencyService } from '../idempotency/idempotency.service';
import { Order, OrderStatus } from '../../database/entities/order.entity';
import { OrderItem } from '../../database/entities/order-item.entity';
import { toOrderView } from '../orders/order.view';
import { Product } from '../../database/entities/product.entity';
import { RedisService } from '../redis/redis.service';
import { CheckoutDto } from './checkout.dto';

export interface CheckoutResult {
  replayed: boolean;
  status: number;
  body: unknown;
}

@Injectable()
export class CheckoutService {
  private readonly logger = new Logger(CheckoutService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
    private readonly redisService: RedisService,
    private readonly idempotencyService: IdempotencyService,
  ) {}

  async checkout(dto: CheckoutDto, idempotencyKey: string): Promise<CheckoutResult> {
    const requestHash = hashRequest({
      cartId: dto.cartId,
      couponCode: dto.couponCode ?? null,
      acceptPriceChanges: dto.acceptPriceChanges ?? false,
    });

    const replay = await this.idempotencyService.findReplay(idempotencyKey, requestHash);
    if (replay) {
      return replay;
    }

    const idempotencyToken = randomUUID();
    const cartToken = randomUUID();
    const idempotencyLockKey = `lock:idem:${idempotencyKey}`;
    const cartLockKey = `lock:checkout:cart:${dto.cartId}`;

    const idempotencyLockTtl = this.configService.getOrThrow<number>('redis.idempotencyLockTtlMs');
    const cartLockTtl = this.configService.getOrThrow<number>('redis.cartLockTtlMs');
    const acquireTimeout = this.configService.getOrThrow<number>('redis.lockAcquireTimeoutMs');

    let idempotencyLocked = false;
    let cartLocked = false;

    try {
      idempotencyLocked = await this.acquireLock(
        idempotencyLockKey,
        idempotencyToken,
        idempotencyLockTtl,
        acquireTimeout,
      );
      if (!idempotencyLocked) {
        throw new DomainError(
          ErrorCode.IDEMPOTENCY_IN_PROGRESS,
          'A checkout with this idempotency key is already in progress',
          HttpStatus.CONFLICT,
        );
      }

      cartLocked = await this.acquireLock(cartLockKey, cartToken, cartLockTtl, acquireTimeout);
      if (!cartLocked) {
        throw new DomainError(
          ErrorCode.CHECKOUT_IN_PROGRESS,
          'A checkout for this cart is already in progress',
          HttpStatus.CONFLICT,
        );
      }

      return await this.dataSource.transaction(async (manager) => {
        const replayInTransaction = await this.idempotencyService.begin(
          manager,
          idempotencyKey,
          requestHash,
        );
        if (replayInTransaction) {
          return replayInTransaction;
        }

        const orderView = await this.executeCheckout(manager, dto);
        await this.idempotencyService.complete(
          manager,
          idempotencyKey,
          HttpStatus.CREATED,
          orderView,
        );

        return {
          replayed: false,
          status: HttpStatus.CREATED,
          body: orderView,
        };
      });
    } finally {
      if (cartLocked) {
        await this.releaseLock(cartLockKey, cartToken);
      }
      if (idempotencyLocked) {
        await this.releaseLock(idempotencyLockKey, idempotencyToken);
      }
    }
  }

  private async executeCheckout(manager: EntityManager, dto: CheckoutDto) {
    const cart = await manager.findOne(Cart, {
      where: { id: dto.cartId },
      lock: { mode: 'pessimistic_write' },
    });

    if (!cart) {
      throw new DomainError(ErrorCode.CART_NOT_FOUND, 'Cart not found', HttpStatus.NOT_FOUND);
    }

    if (cart.status === CartStatus.CHECKED_OUT) {
      const existingOrder = await manager.findOne(Order, { where: { cartId: cart.id } });
      throw new DomainError(
        ErrorCode.CART_ALREADY_CHECKED_OUT,
        'Cart has already been checked out',
        HttpStatus.CONFLICT,
        existingOrder ? { orderId: existingOrder.id } : undefined,
      );
    }

    const items = await manager.find(CartItem, {
      where: { cartId: cart.id },
      order: { createdAt: 'ASC' },
    });
    if (items.length === 0) {
      throw new DomainError(ErrorCode.CART_EMPTY, 'Cart is empty', HttpStatus.UNPROCESSABLE_ENTITY);
    }

    const productIds = [...new Set(items.map((item) => item.productId))].sort();
    const products = await manager.find(Product, {
      where: { id: In(productIds) },
      order: { id: 'ASC' },
      lock: { mode: 'pessimistic_write' },
    });
    const productsById = new Map(products.map((product) => [product.id, product]));

    for (const item of items) {
      if (!productsById.has(item.productId)) {
        throw new DomainError(
          ErrorCode.PRODUCT_NOT_FOUND,
          'Product not found',
          HttpStatus.NOT_FOUND,
          {
            productId: item.productId,
          },
        );
      }
    }

    const changedItems = items.filter(
      (item) => productsById.get(item.productId)!.priceCents !== item.unitPriceCents,
    );
    if (changedItems.length > 0 && !dto.acceptPriceChanges) {
      throw new DomainError(
        ErrorCode.PRICE_CHANGED,
        'Product prices have changed since items were added to the cart',
        HttpStatus.CONFLICT,
        {
          items: changedItems.map((item) => ({
            productId: item.productId,
            cartUnitPriceCents: item.unitPriceCents,
            currentUnitPriceCents: productsById.get(item.productId)!.priceCents,
          })),
        },
      );
    }

    for (const item of items) {
      const product = productsById.get(item.productId)!;
      if (item.quantity > product.inventory) {
        throw new DomainError(
          ErrorCode.INSUFFICIENT_INVENTORY,
          'Not enough inventory for the requested quantity',
          HttpStatus.CONFLICT,
          { productId: item.productId, requested: item.quantity, available: product.inventory },
        );
      }
    }

    const coupon = await this.loadCoupon(manager, dto.couponCode);

    const lines = items.map((item) => {
      const product = productsById.get(item.productId)!;
      return {
        item,
        product,
        lineTotalCents: calculateLineTotalCents(product.priceCents, item.quantity),
      };
    });

    const subtotalCents = sumCents(lines.map((line) => line.lineTotalCents));
    const discountCents = coupon
      ? calculateDiscountCents(subtotalCents, coupon.discountPercent)
      : 0;
    const totalCents = calculateTotalCents(subtotalCents, discountCents);

    for (const line of lines) {
      const result = await manager
        .createQueryBuilder()
        .update(Product)
        .set({ inventory: () => 'inventory - :quantity' })
        .where('id = :productId')
        .andWhere('inventory >= :quantity')
        .setParameters({ quantity: line.item.quantity, productId: line.product.id })
        .execute();

      if (result.affected !== 1) {
        throw new DomainError(
          ErrorCode.INSUFFICIENT_INVENTORY,
          'Not enough inventory for the requested quantity',
          HttpStatus.CONFLICT,
          {
            productId: line.product.id,
            requested: line.item.quantity,
            available: line.product.inventory,
          },
        );
      }
    }

    const orderRepository = manager.getRepository(Order);
    const order = await orderRepository.save(
      orderRepository.create({
        cartId: cart.id,
        status: OrderStatus.PLACED,
        subtotalCents,
        discountCents,
        totalCents,
        couponId: coupon?.id ?? null,
        couponCode: coupon?.code ?? null,
        couponDiscountPercent: coupon?.discountPercent ?? null,
        createdAt: new Date(),
      }),
    );

    const orderItemRepository = manager.getRepository(OrderItem);
    const orderItems = await orderItemRepository.save(
      lines.map((line) =>
        orderItemRepository.create({
          orderId: order.id,
          productId: line.product.id,
          productName: line.product.name,
          unitPriceCents: line.product.priceCents,
          quantity: line.item.quantity,
          lineTotalCents: line.lineTotalCents,
        }),
      ),
    );

    await manager.update(Cart, cart.id, { status: CartStatus.CHECKED_OUT });

    if (coupon) {
      await manager.update(Coupon, coupon.id, {
        status: CouponStatus.REDEEMED,
        redeemedAt: new Date(),
        redeemedOrderId: order.id,
      });
    }

    return toOrderView(order, orderItems);
  }

  private async loadCoupon(
    manager: EntityManager,
    couponCode: string | undefined,
  ): Promise<Coupon | null> {
    if (!couponCode) {
      return null;
    }

    const coupon = await manager.findOne(Coupon, {
      where: { code: couponCode },
      lock: { mode: 'pessimistic_write' },
    });
    if (!coupon) {
      throw new DomainError(ErrorCode.COUPON_NOT_FOUND, 'Coupon not found', HttpStatus.NOT_FOUND, {
        code: couponCode,
      });
    }
    if (coupon.status === CouponStatus.REDEEMED) {
      throw new DomainError(
        ErrorCode.COUPON_ALREADY_REDEEMED,
        'Coupon has already been redeemed',
        HttpStatus.CONFLICT,
        { code: couponCode },
      );
    }
    if (coupon.expiresAt && coupon.expiresAt.getTime() <= Date.now()) {
      throw new DomainError(ErrorCode.COUPON_EXPIRED, 'Coupon has expired', HttpStatus.CONFLICT, {
        code: couponCode,
      });
    }
    return coupon;
  }

  private async acquireLock(
    key: string,
    token: string,
    ttlMs: number,
    timeoutMs: number,
  ): Promise<boolean> {
    try {
      return await this.redisService.acquireLockWithWait(key, token, ttlMs, timeoutMs);
    } catch (error) {
      this.logger.error(
        `Redis lock acquisition failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new DomainError(
        ErrorCode.SERVICE_UNAVAILABLE,
        'Checkout is temporarily unavailable',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  private async releaseLock(key: string, token: string): Promise<void> {
    try {
      await this.redisService.releaseLock(key, token);
    } catch (error) {
      this.logger.warn(
        `Redis lock release failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
