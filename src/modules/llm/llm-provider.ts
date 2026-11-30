import { 
    LlmRequest, 
    LlmResponse, 
    LlmStreamEvent 
} from './llm.types';

/**
 * The contract every model provider implements. The rest of the app depends on this
 * abstract class only, so switching from Gemini to another provider means writing one
 * new class and changing one line in LlmModule.
 */
export abstract class LlmProvider {
  abstract readonly name: string;
  abstract readonly model: string;

  // One request, one complete answer
  abstract generate(request: LlmRequest): Promise<LlmResponse>;

  // Yields text pieces as the model writes them, then one final `done` event with usage
  abstract stream(request: LlmRequest): AsyncGenerator<LlmStreamEvent>;
}
