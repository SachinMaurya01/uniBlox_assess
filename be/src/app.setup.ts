import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import { FastifyInstance } from 'fastify';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { registerRequestIdHook } from './common/middleware/request-id.middleware';

export interface ConfigureAppOptions {
  enableShutdownHooks?: boolean;
}

export const configureApp = async (
  app: NestFastifyApplication,
  options: ConfigureAppOptions = {},
): Promise<void> => {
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

  if (options.enableShutdownHooks !== false) {
    app.enableShutdownHooks();
  }
};
