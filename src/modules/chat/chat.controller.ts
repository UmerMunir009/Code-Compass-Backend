import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Body,
  Controller,
  Post,
  Res,
  UseFilters,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user';
import { toPublicError } from '../llm/errors/public-error';
import { LlmExceptionFilter } from '../llm/filters/llm-exception.filter';
import { LlmStreamEvent } from '../llm/llm.types';
import { ChatService } from './chat.service';
import { ChatStreamDto } from './dto/chat-stream.dto';

@Controller('chat')
@UseFilters(LlmExceptionFilter)
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  /**
   * Streams the answer as Server-Sent Events:
   *   event: delta  data: {"text":"..."}                      (many times)
   *   event: done   data: {"requestId","usage","finishReason"} (once, at the end)
   *   event: error  data: {"message":"..."}                   (only if it fails mid-stream)
   */
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('stream')
  async stream(
    @Body() dto: ChatStreamDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ): Promise<void> {
    if (dto.messages[dto.messages.length - 1].role !== 'user') {
      throw new BadRequestException('The last message must be from the user');
    }

    const requestId = randomUUID();

    // When the browser disconnects (tab closed, Stop pressed) the response emits "close"
    // before it was ended. Aborting here cancels the upstream request to the model.
    const abort = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) abort.abort();
    });

    const events = this.chatService.stream(
      dto.messages,
      { requestId, userId: user.id },
      abort.signal,
    );

    // Wait for the first event BEFORE opening the stream. If the provider fails right away
    // (rate limit, bad key...) we can still answer with a proper HTTP status code.
    let step = await events.next();
    if (abort.signal.aborted) return;

    this.openStream(res, requestId);

    try {
      while (!step.done) {
        this.writeEvent(res, step.value, requestId);
        step = await events.next();
      }
    } catch (error) {
      if (!abort.signal.aborted) {
        this.write(res, 'error', { message: toPublicError(error).message });
      }
    } finally {
      res.end();
    }
  }

  private openStream(res: Response, requestId: string): void {
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no'); // stop proxies (nginx) from holding the stream back
    res.setHeader('X-Request-Id', requestId);
    res.flushHeaders();
    res.socket?.setNoDelay(true); // send small packets immediately instead of batching them
  }

  private writeEvent(res: Response, event: LlmStreamEvent, requestId: string): void {
    if (event.type === 'delta') {
      this.write(res, 'delta', { text: event.text });
    } else {
      this.write(res, 'done', {
        requestId,
        usage: event.usage,
        finishReason: event.finishReason,
      });
    }
  }

  private write(res: Response, event: string, data: unknown): void {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }
}
