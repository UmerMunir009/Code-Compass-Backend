import { ArgumentsHost, Catch, ExceptionFilter, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { LlmProviderError, LlmTimeoutError } from '../errors/llm.errors';
import { toPublicError } from '../errors/public-error';

/**
 * Turns provider failures that happen BEFORE a stream starts into normal HTTP errors
 * (429, 504, 502...). That lets the client react to the status code, for example by
 * retrying with backoff on 429.
 */
@Catch(LlmProviderError, LlmTimeoutError)
export class LlmExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(LlmExceptionFilter.name);

  catch(exception: LlmProviderError | LlmTimeoutError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const { status, message } = toPublicError(exception);

    this.logger.warn(`LLM call failed: ${exception.message}`);

    if (response.headersSent) return;
    response.status(status).json({ statusCode: status, message, error: HttpStatus[status] });
  }
}
