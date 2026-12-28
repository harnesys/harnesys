import type { ModelBinding } from 'harnesys';

export interface TranscriptionInput {
  audioBase64: string;
  mimeType?: string;
  language?: string;
  prompt?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface TranscriptionResult {
  text: string;
  durationInSeconds?: number;
  usage?: unknown;
}

export abstract class TranscriptionPort {
  abstract transcribe(
    binding: ModelBinding,
    input: TranscriptionInput,
  ): Promise<TranscriptionResult>;
}
