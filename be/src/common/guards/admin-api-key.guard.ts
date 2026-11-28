import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FastifyRequest } from 'fastify';
import { DomainError } from '../errors/domain.error';
import { ErrorCode } from '../errors/error-code';
import { timingSafeEqualStrings } from '../utils/timing-safe';

@Injectable()
export class AdminApiKeyGuard implements CanActivate {
  constructor(private readonly configService: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const header = request.headers['x-admin-key'];
    const provided = Array.isArray(header) ? header[0] : header;
    const expected = this.configService.getOrThrow<string>('auth.adminApiKey');

    if (!provided || !timingSafeEqualStrings(provided, expected)) {
      throw new DomainError(
        ErrorCode.UNAUTHORIZED,
        'Invalid or missing admin API key',
        HttpStatus.UNAUTHORIZED,
      );
    }

    return true;
  }
}
