import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Env } from '../../../config/env.validation';
import { LlmProviderError } from '../errors/llm.errors';
import { LlmProvider } from '../llm-provider';
import { LlmRequest, LlmResponse, LlmStreamEvent, LlmUsage } from '../llm.types';
import { readSseData } from '../utils/sse-reader';

interface GeminiPart {
  text?: string;
  thought?: boolean;
}

interface GeminiChunk {
  candidates?: Array<{
    content?: { parts?: GeminiPart[] };
    finishReason?: string;
  }>;
  promptFeedback?: { blockReason?: string };
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
  };
}

@Injectable()
export class GeminiProvider extends LlmProvider {
  readonly name = 'gemini';
  readonly model: string;

  private readonly apiKey: string;
  private readonly baseUrl: string;

  constructor(config: ConfigService<Env, true>) {
    super();
    this.apiKey = config.get('GEMINI_API_KEY', { infer: true });
    this.model = config.get('GEMINI_MODEL', { infer: true });
    this.baseUrl = config.get('GEMINI_BASE_URL', { infer: true });
  }

  async generate(request: LlmRequest): Promise<LlmResponse> {
    const response = await this.post('generateContent', request);
    const chunk = (await response.json()) as GeminiChunk;

    this.assertNotBlocked(chunk);

    return {
      text: this.extractText(chunk),
      usage: this.extractUsage(chunk) ?? { inputTokens: null, outputTokens: null },
      finishReason: chunk.candidates?.[0]?.finishReason ?? null,
    };
  }

  async *stream(request: LlmRequest): AsyncGenerator<LlmStreamEvent> {
    const response = await this.post('streamGenerateContent?alt=sse', request);

    if (!response.body) {
      throw new LlmProviderError('The model returned an empty response', 502, true);
    }

    let usage: LlmUsage = { inputTokens: null, outputTokens: null };
    let finishReason: string | null = null;

    for await (const data of readSseData(response.body)) {
      const chunk = JSON.parse(data) as GeminiChunk;
      this.assertNotBlocked(chunk);

      const text = this.extractText(chunk);
      if (text) yield { type: 'delta', text };

      // Usage is reported cumulatively; the latest value is the final total.
      usage = this.extractUsage(chunk) ?? usage;
      finishReason = chunk.candidates?.[0]?.finishReason ?? finishReason;
    }

    yield { type: 'done', usage, finishReason };
  }

  // ---------------------------------------------------------------------------

  private async post(path: string, request: LlmRequest): Promise<Response> {
    const url = `${this.baseUrl}/models/${this.model}:${path}`;

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.apiKey },
      body: JSON.stringify(this.buildBody(request)),
      signal: request.signal,
    });

    if (!response.ok) {
      throw await this.toProviderError(response);
    }
    return response;
  }

  /** Translates our neutral request into Gemini's JSON format. */
  private buildBody(request: LlmRequest) {
    return {
      ...(request.system && { systemInstruction: { parts: [{ text: request.system }] } }),
      // Gemini calls the assistant role "model".
      contents: request.messages.map((message) => ({
        role: message.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: message.content }],
      })),
      generationConfig: {
        ...(request.temperature !== undefined && { temperature: request.temperature }),
        ...(request.maxOutputTokens !== undefined && { maxOutputTokens: request.maxOutputTokens }),
      },
    };
  }

  private extractText(chunk: GeminiChunk): string {
    const parts = chunk.candidates?.[0]?.content?.parts ?? [];
    return parts
      .filter((part) => !part.thought)
      .map((part) => part.text ?? '')
      .join('');
  }

  private extractUsage(chunk: GeminiChunk): LlmUsage | null {
    const meta = chunk.usageMetadata;
    if (!meta) return null;

    return {
      inputTokens: meta.promptTokenCount ?? null,
      // Reasoning ("thinking") tokens are billed as output, so they count here.
      outputTokens:
        meta.candidatesTokenCount !== undefined || meta.thoughtsTokenCount !== undefined
          ? (meta.candidatesTokenCount ?? 0) + (meta.thoughtsTokenCount ?? 0)
          : null,
    };
  }

  private assertNotBlocked(chunk: GeminiChunk): void {
    const reason = chunk.promptFeedback?.blockReason;
    if (reason) {
      throw new LlmProviderError(`The request was blocked by the model's safety filters (${reason})`, 400, false);
    }
  }

  private async toProviderError(response: Response): Promise<LlmProviderError> {
    let detail = '';
    try {
      const body = (await response.json()) as { error?: { message?: string } };
      detail = body.error?.message ?? '';
    } catch {
      // Body was not JSON; the status code is enough.
    }

    const status = response.status;
    const retryable = status === 429 || status >= 500;
    const message = detail || `Model provider responded with status ${status}`;
    return new LlmProviderError(message, status, retryable);
  }
}
