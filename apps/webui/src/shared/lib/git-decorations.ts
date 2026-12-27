import { useSyncExternalStore } from 'react';

export type GitDecorationsMode = 'auto' | 'on' | 'off';

export const GIT_DECORATIONS_STORAGE_KEY = 'git-decorations';
export const GIT_DECORATIONS_AUTO_DISABLE_MS = 800;

const listeners = new Set<() => void>();
const statusDurations = new Map<string, number>();
let cachedMode: GitDecorationsMode | null = null;

function isMode(value: unknown): value is GitDecorationsMode {
  return value === 'auto' || value === 'on' || value === 'off';
}

export function getGitDecorationsMode(): GitDecorationsMode {
  if (cachedMode !== null) {
    return cachedMode;
  }
  try {
    const stored = globalThis.localStorage?.getItem(GIT_DECORATIONS_STORAGE_KEY);
    cachedMode = isMode(stored) ? stored : 'auto';
  } catch {
    cachedMode = 'auto';
  }
  return cachedMode;
}

export function setGitDecorationsMode(mode: GitDecorationsMode): void {
  cachedMode = mode;
  try {
    globalThis.localStorage?.setItem(GIT_DECORATIONS_STORAGE_KEY, mode);
  } catch {}
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useGitDecorationsMode(): [GitDecorationsMode, (mode: GitDecorationsMode) => void] {
  const mode = useSyncExternalStore(subscribe, getGitDecorationsMode, getGitDecorationsMode);
  return [mode, setGitDecorationsMode];
}

export function recordGitStatusDuration(sourceId: string, durationMs: number): void {
  statusDurations.set(sourceId, durationMs);
}

export function shouldDecorateGitFiles(
  mode: GitDecorationsMode,
  durationMs: number | undefined,
): boolean {
  if (mode === 'off') {
    return false;
  }
  if (mode === 'on') {
    return true;
  }
  return durationMs === undefined || durationMs <= GIT_DECORATIONS_AUTO_DISABLE_MS;
}

export function gitDecorationsEnabled(
  sourceId: string,
  mode: GitDecorationsMode = getGitDecorationsMode(),
): boolean {
  return shouldDecorateGitFiles(mode, statusDurations.get(sourceId));
}
