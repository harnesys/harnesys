import { transcribeAudio } from '@/shared/api/model-execution';
import { getDictationLang, getDictationPrompt } from '@/shared/api/voice-prefs';
import { type DictationSession, startDictation } from '@/shared/lib/browser-speech';
import {
  startVoiceCapture,
  type VoiceCapture,
  type VoiceCaptureRecording,
} from '@/shared/lib/voice-capture';
import { toast } from '@/shared/ui/toast';
import type {
  VoiceInputArgs,
  VoiceInputController,
  VoiceInputSnapshot,
} from './voice-input-types.ts';
import { joinTranscript, microphoneError } from './voice-transcript.ts';

const LEVEL_INTERVAL_MS = 80;
const CLOCK_INTERVAL_MS = 250;

export function createVoiceController(getArgs: () => VoiceInputArgs): VoiceInputController {
  let snapshot: VoiceInputSnapshot = { state: 'idle', level: 0, elapsedMs: 0 };
  const listeners = new Set<() => void>();
  let generation = 0;
  let session: DictationSession | null = null;
  let capture: VoiceCapture | null = null;
  let acquiring = false;
  let chunks: string[] = [];
  let interim = '';
  let previewText = '';
  let startedAt = 0;
  let clockTimer: ReturnType<typeof setInterval> | undefined;
  let lastLevelAt = 0;
  let failureNotified = false;
  let queue: Promise<void> = Promise.resolve();
  let sessionSource: { provider: string; model: string } | null = null;
  let sessionLanguage: string | null = null;
  let sessionPrompt: string | null = null;
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    start,
    stop,
    cancel,
    toggle,
    dispose: cancel,
  };

  function notify(): void {
    for (const listener of listeners) {
      listener();
    }
  }

  function update(patch: Partial<VoiceInputSnapshot>): void {
    const next = { ...snapshot, ...patch };
    if (
      next.state === snapshot.state &&
      next.level === snapshot.level &&
      next.elapsedMs === snapshot.elapsedMs
    ) {
      return;
    }
    snapshot = next;
    notify();
  }
  function stopClock(): void {
    if (clockTimer !== undefined) {
      clearInterval(clockTimer);
      clockTimer = undefined;
    }
  }
  function startClock(): void {
    stopClock();
    startedAt = Date.now();
    clockTimer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedAt) / 1000) * 1000;
      if (elapsed !== snapshot.elapsedMs) {
        update({ elapsedMs: elapsed });
      }
    }, CLOCK_INTERVAL_MS);
  }
  function enterRecording(): void {
    startClock();
    update({ state: 'recording', level: 0, elapsedMs: 0 });
  }
  function enterTranscribing(): void {
    stopClock();
    update({ state: 'transcribing', level: 0, elapsedMs: 0 });
  }
  function enterIdle(): void {
    stopClock();
    update({ state: 'idle', level: 0, elapsedMs: 0 });
  }

  function resetTranscript(): void {
    chunks = [];
    interim = '';
    previewText = '';
  }
  function publishPreview(): void {
    previewText = joinTranscript(chunks, interim);
    getArgs().onPreview(previewText);
  }

  function finishSession(): void {
    const text = previewText.trim();
    resetTranscript();
    sessionSource = null;
    enterIdle();
    if (text) {
      getArgs().onCommit();
      return;
    }
    getArgs().onCancel();
  }

  function onLevel(level: number): void {
    if (snapshot.state !== 'recording') {
      return;
    }
    const now = Date.now();
    if (now - lastLevelAt < LEVEL_INTERVAL_MS) {
      return;
    }
    lastLevelAt = now;
    const rounded = Math.round(Math.min(1, Math.max(0, level)) * 20) / 20;
    if (rounded !== snapshot.level) {
      update({ level: rounded });
    }
  }

  function start(): void {
    if (snapshot.state !== 'idle') {
      return;
    }
    const { source } = getArgs();
    if (!source) {
      return;
    }
    generation += 1;
    const gen = generation;
    resetTranscript();
    failureNotified = false;
    sessionLanguage = getDictationLang();
    sessionPrompt = getDictationPrompt();
    enterRecording();
    if (source.kind === 'browser') {
      startBrowser(gen);
      return;
    }
    void startModel(gen, source.provider, source.model);
  }

  function startBrowser(gen: number): void {
    const active = startDictation(sessionLanguage, {
      onInterim: (text) => {
        if (gen !== generation) {
          return;
        }
        interim = text;
        publishPreview();
      },
      onFinal: (text) => {
        if (gen !== generation) {
          return;
        }
        if (text) {
          chunks.push(text);
        }
        interim = '';
        publishPreview();
      },
      onError: (message) => {
        if (gen !== generation) {
          return;
        }
        toast.add({ title: message });
      },
      onEnd: () => {
        if (gen !== generation) {
          return;
        }
        session = null;
        finishSession();
      },
    });
    if (!active) {
      enterIdle();
      toast.add({ title: 'Speech recognition is not supported in this browser' });
      return;
    }
    if (snapshot.state !== 'recording') {
      return;
    }
    session = active;
  }

  async function startModel(gen: number, provider: string, model: string): Promise<void> {
    acquiring = true;
    sessionSource = { provider, model };
    let active: VoiceCapture;
    try {
      active = await startVoiceCapture({
        onLevel: (level) => {
          if (gen === generation) {
            onLevel(level);
          }
        },
        onSegment: (recording) => {
          if (gen === generation) {
            enqueueSegment(gen, recording);
          }
        },
      });
    } catch (error) {
      if (gen !== generation) {
        return;
      }
      acquiring = false;
      sessionSource = null;
      enterIdle();
      toast.add({ title: microphoneError(error) });
      return;
    }
    acquiring = false;
    if (gen !== generation) {
      void active.cancel();
      return;
    }
    capture = active;
  }

  function enqueueSegment(gen: number, recording: VoiceCaptureRecording): void {
    const target = sessionSource;
    if (!target) {
      return;
    }
    const language = sessionLanguage ?? undefined;
    const prompt = sessionPrompt ?? undefined;
    queue = queue.then(async () => {
      if (gen !== generation) {
        return;
      }
      try {
        const result = await transcribeAudio({
          ref: target,
          audioBase64: recording.audioBase64,
          mimeType: recording.mimeType,
          language,
          prompt,
        });
        if (gen !== generation) {
          return;
        }
        failureNotified = false;
        const text = result.text.trim();
        if (text) {
          chunks.push(text);
          publishPreview();
        }
      } catch {
        if (gen !== generation) {
          return;
        }
        if (!failureNotified) {
          failureNotified = true;
          toast.add({ title: 'Voice transcription failed' });
        }
      }
    });
  }

  function stop(): void {
    if (snapshot.state !== 'recording') {
      return;
    }
    const gen = generation;
    if (session) {
      enterTranscribing();
      session.stop();
      return;
    }
    const active = capture;
    if (active) {
      capture = null;
      enterTranscribing();
      void finishCapture(active, gen);
      return;
    }
    if (acquiring) {
      generation += 1;
      acquiring = false;
      sessionSource = null;
      resetTranscript();
      enterIdle();
      getArgs().onCancel();
    }
  }

  async function finishCapture(active: VoiceCapture, gen: number): Promise<void> {
    try {
      await active.stop();
    } catch {
      if (gen === generation) {
        toast.add({ title: 'Voice recording failed' });
      }
    }
    await queue;
    if (gen !== generation) {
      return;
    }
    finishSession();
  }

  function cancel(): void {
    if (snapshot.state === 'idle') {
      return;
    }
    generation += 1;
    acquiring = false;
    const activeSession = session;
    session = null;
    activeSession?.stop();
    const activeCapture = capture;
    capture = null;
    if (activeCapture) {
      void activeCapture.cancel();
    }
    sessionSource = null;
    resetTranscript();
    queue = Promise.resolve();
    enterIdle();
    getArgs().onCancel();
  }

  function toggle(): void {
    if (snapshot.state === 'recording') {
      stop();
      return;
    }
    if (snapshot.state === 'idle') {
      start();
    }
  }
}
