import { randomUUID } from 'node:crypto';
import { FastifyInstance } from 'fastify';

export const registerRequestIdHook = (app: FastifyInstance): void => {
  app.addHook('onRequest', (request, reply, done) => {
    const header = request.headers['x-request-id'];
    const incoming = Array.isArray(header) ? header[0] : header;
    const requestId =
      typeof incoming === 'string' && incoming.trim().length > 0 ? incoming.trim() : randomUUID();

    request.headers['x-request-id'] = requestId;
    reply.header('x-request-id', requestId);
    done();
  });
};
