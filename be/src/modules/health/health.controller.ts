import { Controller, Get, Res } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { FastifyReply } from 'fastify';
import { DataSource } from 'typeorm';
import { RedisService } from '../redis/redis.service';

type DependencyState = 'up' | 'down';

interface HealthResponse {
  status: 'ok' | 'degraded';
  checks: {
    database: DependencyState;
    redis: DependencyState;
  };
  timestamp: string;
}

@Controller('health')
export class HealthController {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly redisService: RedisService,
  ) {}

  @Get()
  async check(@Res({ passthrough: true }) reply: FastifyReply): Promise<HealthResponse> {
    let database: DependencyState = 'down';
    let redis: DependencyState = 'down';

    try {
      await this.dataSource.query('SELECT 1');
      database = 'up';
    } catch {
      database = 'down';
    }

    try {
      await this.redisService.ping();
      redis = 'up';
    } catch {
      redis = 'down';
    }

    const healthy = database === 'up' && redis === 'up';
    if (!healthy) {
      reply.status(503);
    }

    return {
      status: healthy ? 'ok' : 'degraded',
      checks: { database, redis },
      timestamp: new Date().toISOString(),
    };
  }
}
