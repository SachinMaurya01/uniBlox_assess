import { HttpStatus } from '@nestjs/common';
import { DomainError } from '../../common/errors/domain.error';
import { ErrorCode } from '../../common/errors/error-code';
import { calculateLineTotalCents, sumCents } from '../../common/utils/money';
import { Product } from '../../database/entities/product.entity';
import { CartItem } from '../../database/entities/cart-item.entity';
import { Cart } from '../../database/entities/cart.entity';

export interface CartItemView {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  quantity: number;
  unitPriceCents: number;
  currentPriceCents: number;
  priceChanged: boolean;
  lineTotalCents: number;
  currentLineTotalCents: number;
}

export interface CartView {
  id: string;
  status: Cart['status'];
  items: CartItemView[];
  subtotalCents: number;
  currentSubtotalCents: number;
  priceChanged: boolean;
  createdAt: string;
  updatedAt: string;
}

export const toCartView = (cart: Cart, items: CartItem[], products: Product[]): CartView => {
  const productsById = new Map(products.map((product) => [product.id, product]));

  const itemViews = items.map((item) => {
    const product = productsById.get(item.productId);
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

    return {
      id: item.id,
      productId: item.productId,
      productName: product.name,
      sku: product.sku,
      quantity: item.quantity,
      unitPriceCents: item.unitPriceCents,
      currentPriceCents: product.priceCents,
      priceChanged: item.unitPriceCents !== product.priceCents,
      lineTotalCents: calculateLineTotalCents(item.unitPriceCents, item.quantity),
      currentLineTotalCents: calculateLineTotalCents(product.priceCents, item.quantity),
    };
  });

  return {
    id: cart.id,
    status: cart.status,
    items: itemViews,
    subtotalCents: sumCents(itemViews.map((item) => item.lineTotalCents)),
    currentSubtotalCents: sumCents(itemViews.map((item) => item.currentLineTotalCents)),
    priceChanged: itemViews.some((item) => item.priceChanged),
    createdAt: cart.createdAt.toISOString(),
    updatedAt: cart.updatedAt.toISOString(),
  };
};
