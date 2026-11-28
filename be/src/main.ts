import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';

const DEFAULT_BODY_LIMIT_BYTES = 1_048_576;

const resolveBodyLimit = (): number => {
  const parsed = Number(process.env.HTTP_BODY_LIMIT_BYTES ?? DEFAULT_BODY_LIMIT_BYTES);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_BODY_LIMIT_BYTES;
};

async function bootstrap(): Promise<void> {
  const logger = new Logger('Bootstrap');
  const adapter = new FastifyAdapter({ bodyLimit: resolveBodyLimit(), skipMiddie: true });
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, adapter);

  await configureApp(app);

  const config = app.get(ConfigService);
  const port = config.getOrThrow<number>('port');
  const host = config.getOrThrow<string>('host');

  await app.listen({ port, host });
  logger.log(`API listening on http://${host}:${port}/api/v1`);
}

void bootstrap().catch((error: unknown) => {
  const logger = new Logger('Bootstrap');
  logger.error('Application failed to start', error instanceof Error ? error.stack : String(error));
  process.exit(1);
});
