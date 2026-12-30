import type { ModelBinding } from 'harnesys';

export interface TextGenerationInput {
  system?: string;
  prompt: string;
  maxOutputTokens?: number;
  effort?: string;
  orgId?: string;
  signal?: AbortSignal;
  providerRetryAttempts?: number;
}

export interface TextGenerationResult {
  text: string;
  usage?: unknown;
}

export abstract class TextGenerationPort {
  abstract generate(
    binding: ModelBinding,
    input: TextGenerationInput,
  ): Promise<TextGenerationResult>;
  abstract generateStream(
    binding: ModelBinding,
    input: TextGenerationInput,
    onDelta: (text: string) => void,
  ): Promise<TextGenerationResult>;
}
