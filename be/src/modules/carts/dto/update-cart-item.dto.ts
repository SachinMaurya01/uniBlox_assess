import { Type } from 'class-transformer';
import { IsNumber } from 'class-validator';

export class UpdateCartItemDto {
  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  quantity!: number;
}
