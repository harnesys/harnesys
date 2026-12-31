export type ComposerInsertPayload =
  | { type: 'text'; text: string; skills?: string[] }
  | { type: 'preview-element'; label: string; context: string; href?: string };
type ComposerInsertListener = (payload: ComposerInsertPayload) => void;
const GLOBAL_PENDING_KEY = '__global__';
const listeners = new Map<string, Set<ComposerInsertListener>>();
const pending = new Map<string, ComposerInsertPayload[]>();

function isValidPayload(payload: ComposerInsertPayload): boolean {
  if (payload.type === 'text') {
    return payload.text.trim().length > 0;
  }
  return payload.label.trim().length > 0 && payload.context.trim().length > 0;
}

function activeListeners(): ComposerInsertListener[] {
  const active: ComposerInsertListener[] = [];
  for (const group of listeners.values()) {
    active.push(...group);
  }
  return active;
}

function flushPending(threadId: string, listener: ComposerInsertListener): void {
  const queued = pending.get(threadId);
  if (!queued || queued.length === 0) {
    return;
  }
  pending.delete(threadId);
  for (const payload of queued) {
    listener(payload);
  }
}

export function insertIntoComposer(threadId: string | null, payload: ComposerInsertPayload): void {
  if (!isValidPayload(payload)) {
    return;
  }
  if (threadId === null) {
    const active = activeListeners();
    if (active.length === 0) {
      const queued = pending.get(GLOBAL_PENDING_KEY) ?? [];
      queued.push(payload);
      pending.set(GLOBAL_PENDING_KEY, queued);
      return;
    }
    for (const listener of active) {
      listener(payload);
    }
    return;
  }
  const group = listeners.get(threadId);
  if (!group || group.size === 0) {
    const queued = pending.get(threadId) ?? [];
    queued.push(payload);
    pending.set(threadId, queued);
    return;
  }
  for (const listener of [...group]) {
    listener(payload);
  }
}

export function subscribeComposerInsert(
  threadId: string,
  listener: ComposerInsertListener,
): () => void {
  const group = listeners.get(threadId) ?? new Set<ComposerInsertListener>();
  const wasEmpty = group.size === 0;
  group.add(listener);
  listeners.set(threadId, group);
  if (wasEmpty) {
    flushPending(threadId, listener);
  }
  flushPending(GLOBAL_PENDING_KEY, listener);
  return () => {
    const current = listeners.get(threadId);
    if (!current) {
      return;
    }
    current.delete(listener);
    if (current.size === 0) {
      listeners.delete(threadId);
    }
  };
}
