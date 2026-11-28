import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In } from 'typeorm';
import { DomainError } from '../../common/errors/domain.error';
import { ErrorCode } from '../../common/errors/error-code';
import { Order } from '../../database/entities/order.entity';
import { Product } from '../../database/entities/product.entity';
import { CartItem } from '../../database/entities/cart-item.entity';
import { Cart, CartStatus } from '../../database/entities/cart.entity';
import { CartView, toCartView } from './cart.view';
import { AddCartItemDto } from './dto/add-cart-item.dto';
import { UpdateCartItemDto } from './dto/update-cart-item.dto';

@Injectable()
export class CartsService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async create(): Promise<CartView> {
    const repository = this.dataSource.getRepository(Cart);
    const cart = await repository.save(repository.create({ status: CartStatus.ACTIVE }));
    return this.loadCartView(this.dataSource.manager, cart.id);
  }

  async getById(cartId: string): Promise<CartView> {
    return this.loadCartView(this.dataSource.manager, cartId);
  }

  async addItem(cartId: string, dto: AddCartItemDto): Promise<CartView> {
    return this.dataSource.transaction(async (manager) => {
      const cart = await this.lockCart(manager, cartId);
      await this.assertActiveCart(manager, cart);
      this.assertQuantity(dto.quantity);

      const product = await manager.findOne(Product, { where: { id: dto.productId } });
      if (!product) {
        throw new DomainError(
          ErrorCode.PRODUCT_NOT_FOUND,
          'Product not found',
          HttpStatus.NOT_FOUND,
          {
            productId: dto.productId,
          },
        );
      }

      const existing = await manager.findOne(CartItem, {
        where: { cartId, productId: dto.productId },
      });
      const requestedQuantity = (existing?.quantity ?? 0) + dto.quantity;
      this.assertInventory(dto.productId, requestedQuantity, product.inventory);

      if (existing) {
        existing.quantity = requestedQuantity;
        await manager.save(existing);
      } else {
        await manager.save(
          manager.create(CartItem, {
            cartId,
            productId: dto.productId,
            quantity: dto.quantity,
            unitPriceCents: product.priceCents,
          }),
        );
      }

      return this.loadCartView(manager, cartId);
    });
  }

  async updateItem(cartId: string, itemId: string, dto: UpdateCartItemDto): Promise<CartView> {
    return this.dataSource.transaction(async (manager) => {
      const cart = await this.lockCart(manager, cartId);
      await this.assertActiveCart(manager, cart);
      this.assertQuantity(dto.quantity);

      const item = await manager.findOne(CartItem, { where: { id: itemId, cartId } });
      if (!item) {
        throw new DomainError(
          ErrorCode.CART_ITEM_NOT_FOUND,
          'Cart item not found',
          HttpStatus.NOT_FOUND,
        );
      }

      const product = await manager.findOne(Product, { where: { id: item.productId } });
      if (!product) {
        throw new DomainError(
          ErrorCode.PRODUCT_NOT_FOUND,
          'Product not found',
          HttpStatus.NOT_FOUND,
          {
            productId: item.productId,
          },
        );
      }

      this.assertInventory(item.productId, dto.quantity, product.inventory);
      item.quantity = dto.quantity;
      await manager.save(item);

      return this.loadCartView(manager, cartId);
    });
  }

  async removeItem(cartId: string, itemId: string): Promise<CartView> {
    return this.dataSource.transaction(async (manager) => {
      const cart = await this.lockCart(manager, cartId);
      await this.assertActiveCart(manager, cart);

      const item = await manager.findOne(CartItem, { where: { id: itemId, cartId } });
      if (!item) {
        throw new DomainError(
          ErrorCode.CART_ITEM_NOT_FOUND,
          'Cart item not found',
          HttpStatus.NOT_FOUND,
        );
      }

      await manager.remove(item);
      return this.loadCartView(manager, cartId);
    });
  }

  private async lockCart(manager: EntityManager, cartId: string): Promise<Cart> {
    const cart = await manager.findOne(Cart, {
      where: { id: cartId },
      lock: { mode: 'pessimistic_write' },
    });

    if (!cart) {
      throw new DomainError(ErrorCode.CART_NOT_FOUND, 'Cart not found', HttpStatus.NOT_FOUND);
    }
    return cart;
  }

  private async assertActiveCart(manager: EntityManager, cart: Cart): Promise<void> {
    if (cart.status === CartStatus.CHECKED_OUT) {
      const order = await manager.findOne(Order, { where: { cartId: cart.id } });
      throw new DomainError(
        ErrorCode.CART_ALREADY_CHECKED_OUT,
        'Cart has already been checked out',
        HttpStatus.CONFLICT,
        order ? { orderId: order.id } : undefined,
      );
    }
  }

  private assertQuantity(quantity: number): void {
    if (!Number.isSafeInteger(quantity) || quantity <= 0) {
      throw new DomainError(
        ErrorCode.INVALID_QUANTITY,
        'Quantity must be a positive integer',
        HttpStatus.BAD_REQUEST,
        { quantity },
      );
    }
  }

  private assertInventory(productId: string, requested: number, available: number): void {
    if (requested > available) {
      throw new DomainError(
        ErrorCode.INSUFFICIENT_INVENTORY,
        'Not enough inventory for the requested quantity',
        HttpStatus.CONFLICT,
        { productId, requested, available },
      );
    }
  }

  private async loadCartView(manager: EntityManager, cartId: string): Promise<CartView> {
    const cart = await manager.findOne(Cart, { where: { id: cartId } });
    if (!cart) {
      throw new DomainError(ErrorCode.CART_NOT_FOUND, 'Cart not found', HttpStatus.NOT_FOUND);
    }

    const items = await manager.find(CartItem, {
      where: { cartId },
      order: { createdAt: 'ASC' },
    });
    const productIds = [...new Set(items.map((item) => item.productId))];
    const products = productIds.length
      ? await manager.find(Product, { where: { id: In(productIds) } })
      : [];

    return toCartView(cart, items, products);
  }
}
