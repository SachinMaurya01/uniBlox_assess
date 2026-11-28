import { Type } from 'class-transformer';
import { IsNumber, IsUUID } from 'class-validator';

export class AddCartItemDto {
  @IsUUID()
  productId!: string;

  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  quantity!: number;
}
