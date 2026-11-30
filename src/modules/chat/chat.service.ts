import { Injectable } from '@nestjs/common';
import { LlmService } from '../llm/llm.service';
import { LlmCallContext, LlmMessage, LlmStreamEvent } from '../llm/llm.types';
import { CHAT_MAX_OUTPUT_TOKENS, CHAT_SYSTEM_PROMPT, CHAT_TEMPERATURE } from './chat.constants';

@Injectable()
export class ChatService {
  constructor(private readonly llm: LlmService) {}

  /** Builds the model request for a chat turn and streams the answer. */
  stream(
    messages: LlmMessage[],
    context: LlmCallContext,
    signal: AbortSignal,
  ): AsyncGenerator<LlmStreamEvent> {
    return this.llm.stream(
      {
        system: CHAT_SYSTEM_PROMPT,
        messages,
        temperature: CHAT_TEMPERATURE,
        maxOutputTokens: CHAT_MAX_OUTPUT_TOKENS,
        signal,
      },
      context,
    );
  }
}
