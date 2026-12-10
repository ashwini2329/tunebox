import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Response } from 'express';

export class ApiError extends HttpException {
  constructor(status: number, readonly code: string, message: string) {
    super(message, status);
  }
}

const DEFAULT_CODES: Record<number, string> = {
  400: 'bad_request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  413: 'payload_too_large',
  429: 'rate_limited',
};

/** Every error leaves the API as { error: { code, message, requestId } }. */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('ErrorFilter');

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const requestId = randomUUID();

    let status = 500;
    let code = 'internal_error';
    let message = 'Something went wrong';

    if (exception instanceof ApiError) {
      status = exception.getStatus();
      code = exception.code;
      message = exception.message;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      code = DEFAULT_CODES[status] ?? 'error';
      message = status === 429 ? 'Too many attempts. Try again in a minute.' : exception.message;
    } else {
      this.logger.error(`${requestId} ${exception instanceof Error ? exception.stack : String(exception)}`);
    }

    res.status(status).json({ error: { code, message, requestId } });
  }
}
