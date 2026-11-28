import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, QueryFailedError } from 'typeorm';
import { DomainError } from '../../common/errors/domain.error';
import { ErrorCode } from '../../common/errors/error-code';
import {
  IdempotencyRecord,
  IdempotencyStatus,
} from '../../database/entities/idempotency-record.entity';

export interface IdempotencyResult {
  replayed: boolean;
  status: number;
  body: unknown;
}

const isUniqueViolation = (error: unknown): boolean => {
  if (error instanceof QueryFailedError) {
    const driverError = error.driverError as { code?: string } | undefined;
    return driverError?.code === '23505';
  }
  return false;
};

@Injectable()
export class IdempotencyService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
  ) {}

  normalizeKey(header: string | undefined): string {
    const key = header?.trim();
    if (!key) {
      throw new DomainError(
        ErrorCode.IDEMPOTENCY_KEY_REQUIRED,
        'Idempotency-Key header is required',
        HttpStatus.BAD_REQUEST,
      );
    }
    if (key.length < 8 || key.length > 128) {
      throw new DomainError(
        ErrorCode.VALIDATION_ERROR,
        'Idempotency-Key must be between 8 and 128 characters',
        HttpStatus.BAD_REQUEST,
      );
    }
    return key;
  }

  async findReplay(key: string, requestHash: string): Promise<IdempotencyResult | null> {
    const record = await this.dataSource.getRepository(IdempotencyRecord).findOne({
      where: { key },
    });
    if (!record || this.isExpired(record)) {
      return null;
    }

    if (record.status === IdempotencyStatus.COMPLETED) {
      if (record.requestHash !== requestHash) {
        throw this.keyReused();
      }
      return {
        replayed: true,
        status: record.responseStatus ?? HttpStatus.OK,
        body: record.responseBody ?? {},
      };
    }

    if (record.status === IdempotencyStatus.PROCESSING && !this.isStale(record)) {
      throw this.inProgress();
    }

    return null;
  }

  async begin(
    manager: EntityManager,
    key: string,
    requestHash: string,
  ): Promise<IdempotencyResult | null> {
    const repository = manager.getRepository(IdempotencyRecord);
    const existing = await repository.findOne({
      where: { key },
      lock: { mode: 'pessimistic_write' },
    });

    if (existing) {
      if (this.isExpired(existing)) {
        await repository.delete({ key });
      } else if (existing.status === IdempotencyStatus.COMPLETED) {
        if (existing.requestHash !== requestHash) {
          throw this.keyReused();
        }
        return {
          replayed: true,
          status: existing.responseStatus ?? HttpStatus.OK,
          body: existing.responseBody ?? {},
        };
      } else if (existing.status === IdempotencyStatus.PROCESSING) {
        if (!this.isStale(existing)) {
          throw this.inProgress();
        }
        await repository.delete({ key });
      }
    }

    try {
      await repository.insert({
        key,
        requestHash,
        status: IdempotencyStatus.PROCESSING,
        responseStatus: null,
        responseBody: null,
        expiresAt: this.expiresAt(),
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw this.inProgress();
      }
      throw error;
    }

    return null;
  }

  async complete(
    manager: EntityManager,
    key: string,
    status: number,
    body: unknown,
  ): Promise<void> {
    await manager.query(
      'UPDATE idempotency_records SET status = $1, response_status = $2, response_body = $3::jsonb, expires_at = $4 WHERE key = $5',
      [IdempotencyStatus.COMPLETED, status, JSON.stringify(body), this.expiresAt(), key],
    );
  }

  private isExpired(record: IdempotencyRecord): boolean {
    return record.expiresAt !== null && record.expiresAt.getTime() <= Date.now();
  }

  private isStale(record: IdempotencyRecord): boolean {
    const staleAfterMs = this.configService.getOrThrow<number>('redis.idempotencyLockTtlMs') + 5000;
    return Date.now() - record.createdAt.getTime() >= staleAfterMs;
  }

  private expiresAt(): Date {
    const ttlSeconds = this.configService.getOrThrow<number>('redis.idempotencyRecordTtlSeconds');
    return new Date(Date.now() + ttlSeconds * 1000);
  }

  private keyReused(): DomainError {
    return new DomainError(
      ErrorCode.IDEMPOTENCY_KEY_REUSED,
      'Idempotency-Key was already used with a different request',
      HttpStatus.CONFLICT,
    );
  }

  private inProgress(): DomainError {
    return new DomainError(
      ErrorCode.IDEMPOTENCY_IN_PROGRESS,
      'A checkout with this idempotency key is already in progress',
      HttpStatus.CONFLICT,
    );
  }
}
