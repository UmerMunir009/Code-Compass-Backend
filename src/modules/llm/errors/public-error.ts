import { HttpStatus } from '@nestjs/common';
import { LlmProviderError, LlmTimeoutError } from './llm.errors';

export interface PublicError {
  status: number;
  message: string;
}

// Converts any LLM failure into an HTTP status and a user-friendly message
export function toPublicError(error: unknown): PublicError {
  if (error instanceof LlmTimeoutError) {
    return { status: HttpStatus.GATEWAY_TIMEOUT, message: 'The model took too long to respond. Try again.' };
  }

  if (error instanceof LlmProviderError) {
    if (error.status === 429) {
      return {
        status: HttpStatus.TOO_MANY_REQUESTS,
        message: 'The AI service is busy right now. Wait a moment and try again.',
      };
    }
    if (error.status === 400 && !error.retryable) {
      return { status: HttpStatus.BAD_REQUEST, message: error.message };
    }
  }

  return {
    status: HttpStatus.BAD_GATEWAY,
    message: 'The AI service is unavailable right now. Try again shortly.',
  };
}
