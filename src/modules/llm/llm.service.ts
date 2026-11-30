import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Env } from '../../config/env.validation';
import { LlmCall, LlmCallOperation, LlmCallStatus } from './entities/llm-call.entity';
import { LlmProviderError, LlmTimeoutError } from './errors/llm.errors';
import { LlmProvider } from './llm-provider';
import {
  LlmCallContext,
  LlmRequest,
  LlmResponse,
  LlmStreamEvent,
  LlmUsage,
} from './llm.types';

interface CallSignal {
  signal: AbortSignal;
  timedOut: () => boolean;
}

/**
 * The only door to a model in the whole app. It adds three things on top of a provider:
 * a time limit, error normalisation, and a log row (tokens, latency, status) per call.
 */
@Injectable()
export class LlmService {
  private readonly logger = new Logger(LlmService.name);
  private readonly timeoutMs: number;

  constructor(
    private readonly provider: LlmProvider,
    @InjectRepository(LlmCall) private readonly calls: Repository<LlmCall>,
    config: ConfigService<Env, true>,
  ) {
    this.timeoutMs = config.get('LLM_TIMEOUT_MS', { infer: true });
  }

  async generate(request: LlmRequest, context: LlmCallContext): Promise<LlmResponse> {
    const { signal, timedOut } = this.createSignal(request.signal);
    const startedAt = performance.now();

    try {
      const response = await this.provider.generate({ ...request, signal });
      this.record(context, 'generate', 'success', startedAt, null, response.usage, null);
      return response;
    } catch (error) {
      const clientLeft = request.signal?.aborted === true;
      const normalized = this.normalizeError(error, timedOut());
      this.record(
        context,
        'generate',
        clientLeft ? 'aborted' : 'error',
        startedAt,
        null,
        null,
        normalized.message,
      );
      throw normalized;
    }
  }

  /**
   * Streams the answer piece by piece. If the caller aborts (user pressed Stop) or stops
   * reading, the provider request is cancelled and the call is logged as "aborted".
   */
  async *stream(request: LlmRequest, context: LlmCallContext): AsyncGenerator<LlmStreamEvent> {
    const { signal, timedOut } = this.createSignal(request.signal);
    const startedAt = performance.now();

    let firstTokenAt: number | null = null;
    let usage: LlmUsage | null = null;
    let status: LlmCallStatus = 'success';
    let errorMessage: string | null = null;
    let finished = false;

    try {
      for await (const event of this.provider.stream({ ...request, signal })) {
        if (event.type === 'delta' && firstTokenAt === null) firstTokenAt = performance.now();
        if (event.type === 'done') {
          usage = event.usage;
          finished = true;
        }
        yield event;
      }
    } catch (error) {
      if (request.signal?.aborted) {
        status = 'aborted';
        return; // The client is gone, so there is nobody to report an error to.
      }
      status = 'error';
      const normalized = this.normalizeError(error, timedOut());
      errorMessage = normalized.message;
      throw normalized;
    } finally {
      // The consumer stopped reading before the model finished.
      if (status === 'success' && !finished) status = 'aborted';
      this.record(context, 'stream', status, startedAt, firstTokenAt, usage, errorMessage);
    }
  }

  // ---------------------------------------------------------------------------

  /** Combines the caller's abort signal with our own time limit. */
  private createSignal(clientSignal?: AbortSignal): CallSignal {
    const timeout = AbortSignal.timeout(this.timeoutMs);
    const signal = clientSignal ? AbortSignal.any([clientSignal, timeout]) : timeout;
    return { signal, timedOut: () => timeout.aborted && !clientSignal?.aborted };
  }

  private normalizeError(error: unknown, timedOut: boolean): Error {
    if (timedOut) return new LlmTimeoutError(this.timeoutMs);
    if (error instanceof LlmProviderError || error instanceof LlmTimeoutError) return error;

    // Network failures (DNS, connection reset...) surface as a generic TypeError from fetch.
    this.logger.error('Unexpected error while calling the model provider', error as Error);
    return new LlmProviderError('Could not reach the model provider', null, true);
  }

  /** Fire-and-forget: a failed log write must never break a user's answer. */
  private record(
    context: LlmCallContext,
    operation: LlmCallOperation,
    status: LlmCallStatus,
    startedAt: number,
    firstTokenAt: number | null,
    usage: LlmUsage | null,
    errorMessage: string | null,
  ): void {
    const now = performance.now();

    void this.calls
      .insert({
        requestId: context.requestId,
        userId: context.userId,
        provider: this.provider.name,
        model: this.provider.model,
        operation,
        status,
        inputTokens: usage?.inputTokens ?? null,
        outputTokens: usage?.outputTokens ?? null,
        latencyMs: Math.round(now - startedAt),
        timeToFirstTokenMs: firstTokenAt === null ? null : Math.round(firstTokenAt - startedAt),
        errorMessage: errorMessage?.slice(0, 500) ?? null,
      })
      .catch((error: Error) => this.logger.warn(`Could not store llm_calls row: ${error.message}`));
  }
}
