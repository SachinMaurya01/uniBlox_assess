import { Repository, DataSource } from 'typeorm';
import { IdempotencyStatus } from '../../database/entities/idempotency-record.entity';
import { IdempotencyRecord } from '../../database/entities/idempotency-record.entity';

export class IdempotencyRecordRepository {
  private repository: Repository<IdempotencyRecord>;

  constructor(dataSource: DataSource) {
    this.repository = dataSource.getRepository(IdempotencyRecord);
  }

  async findByKey(key: string): Promise<IdempotencyRecord | null> {
    return this.repository.findOne({ where: { key } });
  }

  async findProcessingByKey(key: string): Promise<IdempotencyRecord | null> {
    return this.repository.findOne({ where: { key, status: IdempotencyStatus.PROCESSING } });
  }

  async findCompletedByKey(key: string): Promise<IdempotencyRecord | null> {
    return this.repository.findOne({ where: { key, status: IdempotencyStatus.COMPLETED } });
  }

  async create(record: Partial<IdempotencyRecord>): Promise<IdempotencyRecord> {
    return this.repository.save(this.repository.create(record));
  }

  async updateStatus(
    key: string,
    status: IdempotencyStatus,
    responseStatus?: number,
    responseBody?: string,
  ): Promise<IdempotencyRecord | null> {
    await this.repository.update(key, { status, responseStatus, responseBody });
    return this.findByKey(key);
  }

  async cleanExpired(): Promise<number> {
    const result = await this.repository.delete({ expiresAt: new Date() });
    return result.affected ?? 0;
  }
}
