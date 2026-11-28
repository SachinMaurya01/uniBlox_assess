import { ArgumentsHost, BadRequestException, Logger } from '@nestjs/common';
import { DomainError } from '../errors/domain.error';
import { ErrorCode } from '../errors/error-code';
import { AllExceptionsFilter } from './all-exceptions.filter';

interface MockReply {
  status: jest.Mock;
  send: jest.Mock;
}

const createHost = (): { host: ArgumentsHost; reply: MockReply } => {
  const reply: MockReply = {
    status: jest.fn().mockReturnThis(),
    send: jest.fn(),
  };
  const request = { headers: { 'x-request-id': 'req-123' }, id: 'fallback-id' };
  const host = {
    switchToHttp: () => ({
      getResponse: () => reply,
      getRequest: () => request,
    }),
  } as unknown as ArgumentsHost;

  return { host, reply };
};

describe('AllExceptionsFilter', () => {
  let filter: AllExceptionsFilter;

  beforeEach(() => {
    filter = new AllExceptionsFilter();
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('maps domain errors to the standard envelope', () => {
    const { host, reply } = createHost();

    filter.catch(
      new DomainError(ErrorCode.CART_NOT_FOUND, 'Cart missing', 404, { cartId: 'c1' }),
      host,
    );

    expect(reply.status).toHaveBeenCalledWith(404);
    expect(reply.send).toHaveBeenCalledWith(
      expect.objectContaining({
        error: {
          code: ErrorCode.CART_NOT_FOUND,
          message: 'Cart missing',
          details: { cartId: 'c1' },
        },
        requestId: 'req-123',
      }),
    );
  });

  it('maps validation exceptions', () => {
    const { host, reply } = createHost();

    filter.catch(new BadRequestException({ message: ['quantity must be positive'] }), host);

    expect(reply.status).toHaveBeenCalledWith(400);
    expect(reply.send).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          code: ErrorCode.VALIDATION_ERROR,
          message: 'quantity must be positive',
        }),
      }),
    );
  });

  it('does not leak internal error details', () => {
    const { host, reply } = createHost();

    filter.catch(new Error('database exploded'), host);

    expect(reply.status).toHaveBeenCalledWith(500);
    const payload = reply.send.mock.calls[0][0] as {
      error: { code: string; message: string };
    };
    expect(payload.error.code).toBe(ErrorCode.INTERNAL_ERROR);
    expect(payload.error.message).toBe('Internal server error');
    expect(JSON.stringify(payload)).not.toContain('database exploded');
  });
});
