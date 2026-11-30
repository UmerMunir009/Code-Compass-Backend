export class LlmProviderError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'LlmProviderError';
  }
}

export class LlmTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`The model did not respond within ${Math.round(timeoutMs / 1000)} seconds`);
    this.name = 'LlmTimeoutError';
  }
}
