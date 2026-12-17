import { useEffect, useRef, useState } from 'react';
import { createVoiceController } from './voice-input-controller.ts';
import type { VoiceInputArgs, VoiceInputController } from './voice-input-types.ts';

export type {
  VoiceInputController,
  VoiceInputSnapshot,
  VoiceInputState,
} from './voice-input-types.ts';

export function useVoiceInput(args: VoiceInputArgs): VoiceInputController {
  const argsRef = useRef(args);
  argsRef.current = args;
  const [controller] = useState(() => createVoiceController(() => argsRef.current));
  useEffect(() => () => controller.dispose(), [controller]);
  return controller;
}

export function useVoiceThreadReset(
  thread: { id: string } | null | undefined,
  controller: VoiceInputController,
): void {
  const threadId = thread?.id ?? null;
  const previousRef = useRef(threadId);
  useEffect(() => {
    if (previousRef.current === threadId) {
      return;
    }
    previousRef.current = threadId;
    controller.cancel();
  }, [threadId, controller]);
}
