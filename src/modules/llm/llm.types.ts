export type LlmRole = 'user' | 'assistant';

export interface LlmMessage {
  role: LlmRole;
  content: string;
}

export interface LlmRequest {
  // Rules the model follows for the whole conversation
  system?: string;
  messages: LlmMessage[];
  // 0 = focused and repeatable, higher = more varied
  temperature?: number;
  maxOutputTokens?: number;
  // Aborting this signal cancels the upstream provider request
  signal?: AbortSignal;
}

export interface LlmUsage {
  inputTokens: number | null;
  outputTokens: number | null;
}

export interface LlmResponse {
  text: string;
  usage: LlmUsage;
  finishReason: string | null;
}

export type LlmStreamEvent =
  | { type: 'delta'; text: string }
  | { type: 'done'; usage: LlmUsage; finishReason: string | null };

// Who and what a call belongs to. Stored with the call for later analysis
export interface LlmCallContext {
  requestId: string;
  userId: string | null;
}
