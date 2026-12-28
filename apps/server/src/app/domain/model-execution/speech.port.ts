import type { ModelBinding } from 'harnesys';

export interface SpeechSynthesisInput {
  text: string;
  voice?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface SpeechSynthesisResult {
  audio: Uint8Array;
  mimeType: string;
  usage?: unknown;
}

export abstract class SpeechPort {
  abstract synthesize(
    binding: ModelBinding,
    input: SpeechSynthesisInput,
  ): Promise<SpeechSynthesisResult>;
}
