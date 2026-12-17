import { Loader2Icon, MicIcon, SquareIcon } from 'lucide-react';
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
  useSyncExternalStore,
} from 'react';
import { InputGroupButton } from '@/shared/ui/input-group';
import type { VoiceInputController } from '../model/voice-input';

const HOLD_MS = 300;

export function VoiceInputButton({
  voice,
  hasSource,
}: {
  voice: VoiceInputController;
  hasSource: boolean;
}) {
  const snapshot = useSyncExternalStore(voice.subscribe, voice.getSnapshot);
  const pressStartRef = useRef(0);
  const startedOnPressRef = useRef(false);
  const cancelRef = useRef(voice.cancel);
  cancelRef.current = voice.cancel;
  useEffect(() => {
    if (snapshot.state === 'idle') {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        cancelRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [snapshot.state]);
  if (!hasSource && snapshot.state === 'idle') {
    return null;
  }
  function handlePointerDown(event: ReactPointerEvent<HTMLButtonElement>): void {
    if (event.button !== 0 || snapshot.state === 'transcribing') {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    if (snapshot.state === 'idle') {
      pressStartRef.current = performance.now();
      startedOnPressRef.current = true;
      voice.start();
      return;
    }
    startedOnPressRef.current = false;
    voice.stop();
  }
  function handlePointerUp(): void {
    if (!startedOnPressRef.current) {
      return;
    }
    startedOnPressRef.current = false;
    if (
      performance.now() - pressStartRef.current >= HOLD_MS &&
      voice.getSnapshot().state === 'recording'
    ) {
      voice.stop();
    }
  }
  function handleKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>): void {
    if (event.key !== 'Enter' && event.key !== ' ') {
      return;
    }
    event.preventDefault();
    if (snapshot.state === 'idle') {
      voice.start();
    } else if (snapshot.state === 'recording') {
      voice.stop();
    }
  }
  if (snapshot.state === 'transcribing') {
    return (
      <InputGroupButton size="icon-xs" variant="ghost" disabled title="Transcribing voice input">
        <Loader2Icon className="animate-spin" />
        <span className="sr-only">Transcribing voice input</span>
      </InputGroupButton>
    );
  }
  if (snapshot.state === 'recording') {
    return (
      <InputGroupButton
        size="icon-xs"
        variant="ghost"
        title="Stop voice input"
        aria-label="Stop voice input"
        aria-pressed="true"
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={handleKeyDown}
      >
        <SquareIcon className="text-destructive" />
        <span className="sr-only">Stop voice input</span>
      </InputGroupButton>
    );
  }
  return (
    <InputGroupButton
      size="icon-xs"
      variant="ghost"
      title="Voice input"
      aria-label="Start voice input"
      aria-pressed="false"
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onKeyDown={handleKeyDown}
    >
      <MicIcon />
      <span className="sr-only">Start voice input</span>
    </InputGroupButton>
  );
}
