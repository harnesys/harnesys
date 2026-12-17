import type { VoiceSource } from '@/shared/api/voice-prefs';

export type VoiceInputState = 'idle' | 'recording' | 'transcribing';

export interface VoiceInputSnapshot {
  state: VoiceInputState;
  level: number;
  elapsedMs: number;
}

export interface VoiceInputArgs {
  source: VoiceSource | undefined;
  onPreview(text: string): void;
  onCommit(): void;
  onCancel(): void;
}

export interface VoiceInputController {
  subscribe(listener: () => void): () => void;
  getSnapshot(): VoiceInputSnapshot;
  start(): void;
  stop(): void;
  cancel(): void;
  toggle(): void;
  dispose(): void;
}
