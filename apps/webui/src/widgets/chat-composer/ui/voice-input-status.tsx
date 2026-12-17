import { Loader2Icon, XIcon } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { Button } from '@/shared/ui/button';
import type { VoiceInputController } from '../model/voice-input';

const BARS = [0.55, 0.9, 0.7, 1, 0.6];
const BAR_VARIATION = [0.85, 1, 0.9, 1.1, 0.8];

export function VoiceInputStatus({ voice }: { voice: VoiceInputController }) {
  const snapshot = useSyncExternalStore(voice.subscribe, voice.getSnapshot);
  if (snapshot.state === 'idle') {
    return null;
  }
  const recording = snapshot.state === 'recording';
  const seconds = Math.floor(snapshot.elapsedMs / 1000);
  return (
    <div
      className="mb-2 flex items-center gap-2 rounded-lg border border-border/50 bg-background px-3 py-1.5 text-xs shadow-sm"
      data-testid="voice-input-status"
    >
      {recording ? (
        <>
          <span className="flex h-3.5 items-center gap-0.5" aria-hidden>
            {BARS.map((bar, index) => (
              <i
                key={BAR_VARIATION[index]}
                className="inline-block w-[3px] rounded-full bg-destructive"
                style={{
                  height: `${Math.max(3, Math.round(snapshot.level * bar * BAR_VARIATION[index] * 14))}px`,
                }}
              />
            ))}
          </span>
          <span className="text-foreground">Listening…</span>
          <span className="font-mono text-muted-foreground" aria-hidden>
            {formatElapsed(seconds)}
          </span>
        </>
      ) : (
        <>
          <Loader2Icon className="size-3.5 animate-spin text-muted-foreground" />
          <span className="text-foreground">Transcribing…</span>
        </>
      )}
      <span className="hidden min-w-0 flex-1 truncate text-muted-foreground sm:inline">
        {recording ? 'Click to stop · hold to talk · Esc to cancel' : 'Finishing voice input'}
      </span>
      <Button
        variant="ghost"
        size="icon-xs"
        onClick={voice.cancel}
        title="Cancel voice input"
        aria-label="Cancel voice input"
      >
        <XIcon />
      </Button>
    </div>
  );
}

function formatElapsed(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}
