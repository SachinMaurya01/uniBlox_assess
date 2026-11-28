import 'reflect-metadata';
import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import { FastifyInstance } from 'fastify';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { registerRequestIdHook } from './common/middleware/request-id.middleware';

const DEFAULT_BODY_LIMIT_BYTES = 1_048_576;

const resolveBodyLimit = (): number => {
  const parsed = Number(process.env.HTTP_BODY_LIMIT_BYTES ?? DEFAULT_BODY_LIMIT_BYTES);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_BODY_LIMIT_BYTES;
};

async function bootstrap(): Promise<void> {
  const logger = new Logger('Bootstrap');
  const adapter = new FastifyAdapter({ bodyLimit: resolveBodyLimit() });
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, adapter);

  app.setGlobalPrefix('api/v1', { exclude: ['health'] });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());

  const fastify = app.getHttpAdapter().getInstance() as FastifyInstance;
  registerRequestIdHook(fastify);

  const config = app.get(ConfigService);
  const corsOrigins = config.getOrThrow<string[]>('http.corsOrigins');

  await app.register(helmet);
  await app.register(cors, {
    origin: corsOrigins.length > 0 ? corsOrigins : false,
  });

  app.enableShutdownHooks();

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
