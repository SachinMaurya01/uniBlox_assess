import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { ConfigService } from '@nestjs/config';

// Fastify type extension for swagger auth
declare module 'fastify' {
  interface FastifyInstance {
    swaggerUser: string;
    swaggerPassword: string;
  }
}

const DEFAULT_BODY_LIMIT_BYTES = 1_048_576;

function resolveBodyLimit(limit: number): number {
  return limit;
}

async function bootstrap(): Promise<void> {
  const logger = new Logger('Bootstrap');
  const adapter = new FastifyAdapter({
    bodyLimit: resolveBodyLimit(DEFAULT_BODY_LIMIT_BYTES),
    skipMiddie: true,
  });
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, adapter);

  await configureApp(app);

  const config = new DocumentBuilder()
    .setTitle('Reliable Checkout & Rewards API')
    .setDescription('Ecommerce backend with reliable checkout and rewards')
    .setVersion('1.0')
    .addTag('products')
    .addTag('carts')
    .addTag('checkout')
    .addTag('orders')
    .addTag('admin')
    .addTag('health')
    .addTag('idempotency')
    .addTag('coupens')
    .addTag('reports')
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('docs', app, document, {
    swaggerOptions: {
      persistAuthorization: true,
    },
    customSiteTitle: 'API Documentation',
    customfavIcon: '/favicon.ico',
  });

  const fastifyInstance = app
    .getHttpAdapter()
    .getInstance() as unknown as import('fastify').FastifyInstance;
  const cs = app.get(ConfigService);
  const swaggerUser = cs.getOrThrow<string>('auth.swaggerUser');
  const swaggerPassword = cs.getOrThrow<string>('auth.swaggerPassword');
  fastifyInstance.swaggerUser = swaggerUser;
  fastifyInstance.swaggerPassword = swaggerPassword;

  fastifyInstance.addHook(
    'onRequest',
    (
      request: import('fastify').FastifyRequest,
      reply: import('fastify').FastifyReply,
      done: () => void,
    ) => {
      const protectedPaths = ['/docs', '/docs-json', '/docs-yaml'];
      if (protectedPaths.some((path) => request.url.startsWith(path))) {
        const auth = request.headers['authorization'];
        if (!auth || !auth.startsWith('Basic ')) {
          reply
            .code(401)
            .header('WWW-Authenticate', 'Basic realm="API Docs"')
            .send({
              error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
            });
          return;
        }
        const credentials = Buffer.from(auth.split(' ')[1], 'base64').toString('utf-8');
        const [user, password] = credentials.split(':');
        if (user !== swaggerUser || password !== swaggerPassword) {
          reply
            .code(401)
            .header('WWW-Authenticate', 'Basic realm="API Docs"')
            .send({
              error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
            });
        }
      }
      done();
    },
  );

  const port = process.env.PORT ? Number(process.env.PORT) : 3000;
  const host = process.env.HOST ?? '0.0.0.0';

  await app.listen({ port, host });
  logger.log(`API listening on http://${host}:${port}/api/v1`);
}

void bootstrap().catch((error: unknown) => {
  const logger = new Logger('Bootstrap');
  logger.error('Application failed to start', error instanceof Error ? error.stack : String(error));
  process.exit(1);
});
