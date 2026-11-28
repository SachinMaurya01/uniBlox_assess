import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

export enum IdempotencyStatus {
  PROCESSING = 'PROCESSING',
  COMPLETED = 'COMPLETED',
}

@Entity({ name: 'idempotency_records' })
export class IdempotencyRecord {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 128 })
  key!: string;

  @Column({ type: 'varchar', length: 128, name: 'request_hash' })
  requestHash!: string;

  @Column({ type: 'varchar', length: 20 })
  status!: IdempotencyStatus;

  @Column({ type: 'integer', nullable: true, name: 'response_status' })
  responseStatus!: number | null;

  @Column({ type: 'jsonb', nullable: true, name: 'response_body' })
  responseBody!: string | null;

  @Column({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt!: Date;
}
