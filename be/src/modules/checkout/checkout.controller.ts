import { Body, Controller, Headers, HttpStatus, Post, Res } from '@nestjs/common';
import { FastifyReply } from 'fastify';
import { IdempotencyService } from '../idempotency/idempotency.service';
import { CheckoutDto } from './checkout.dto';
import { CheckoutService } from './checkout.service';

@Controller('checkout')
export class CheckoutController {
  constructor(
    private readonly checkoutService: CheckoutService,
    private readonly idempotencyService: IdempotencyService,
  ) {}

  @Post()
  async checkout(
    @Body() dto: CheckoutDto,
    @Headers('idempotency-key') idempotencyHeader: string | undefined,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<unknown> {
    const idempotencyKey = this.idempotencyService.normalizeKey(idempotencyHeader);
    const result = await this.checkoutService.checkout(dto, idempotencyKey);

    if (result.replayed) {
      reply.header('Idempotent-Replayed', 'true');
    }
    reply.status(result.status ?? HttpStatus.CREATED);

    return result.body;
  }
}
