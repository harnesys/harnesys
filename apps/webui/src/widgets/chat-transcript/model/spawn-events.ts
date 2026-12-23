import type { SessionEvent } from '@harnesys/studio-shared';
import { stableEventKey } from '@/entities/session';

const SPAWN_MARKER_TYPES = new Set(['agent.spawned', 'agent.completed', 'agent.failed']);

function spawnIdOf(event: SessionEvent): string | undefined {
  const value = (event as { spawnId?: unknown }).spawnId;
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function runIdOf(event: SessionEvent): string | undefined {
  return typeof event.runId === 'string' && event.runId.length > 0 ? event.runId : undefined;
}

function collectSubtreeRunIds(
  snapshot: readonly SessionEvent[],
  live: readonly SessionEvent[],
  spawnId: string,
): Set<string> {
  const runIds = new Set([spawnId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const event of [...snapshot, ...live]) {
      if (event.type !== 'agent.spawned') {
        continue;
      }
      const runId = runIdOf(event);
      const childSpawnId = spawnIdOf(event);
      if (runId !== undefined && childSpawnId !== undefined && runIds.has(runId)) {
        if (!runIds.has(childSpawnId)) {
          runIds.add(childSpawnId);
          changed = true;
        }
      }
    }
  }
  return runIds;
}

function belongsToSubtree(
  event: SessionEvent,
  runIds: ReadonlySet<string>,
  spawnId: string,
): boolean {
  const runId = runIdOf(event);
  if (runId !== undefined && runIds.has(runId)) {
    return true;
  }
  const eventSpawnId = spawnIdOf(event);
  if (
    eventSpawnId !== undefined &&
    runIds.has(eventSpawnId) &&
    (eventSpawnId === spawnId || SPAWN_MARKER_TYPES.has(event.type))
  ) {
    // Parent-run markers (agent.spawned/completed/failed) live under the
    // parent runId but belong to the spawn they name.
    return SPAWN_MARKER_TYPES.has(event.type);
  }
  return false;
}

function eventDedupeKey(event: SessionEvent, fallbackIndex: number): string {
  if (typeof event.threadSeq === 'number') {
    return `seq:${event.threadSeq}`;
  }
  return stableEventKey(event) ?? `idx:${fallbackIndex}`;
}

/**
 * Combines the initial subtree snapshot (authoritative history, including
 * parent self-spawn markers) with live thread events for the same spawn
 * subtree. SpawnView keeps receiving thread SSE events into the session store
 * while the snapshot query is not refetched, so merging is what keeps the
 * subagent view and its Running/Done status live without tab switching.
 */
export function mergeSpawnSubtreeEvents(
  snapshot: readonly SessionEvent[],
  live: readonly SessionEvent[],
  spawnId: string,
): SessionEvent[] {
  const runIds = collectSubtreeRunIds(snapshot, live, spawnId);
  const merged = new Map<string, SessionEvent>();
  let fallbackIndex = 0;
  for (const event of snapshot) {
    if (!belongsToSubtree(event, runIds, spawnId)) {
      continue;
    }
    merged.set(eventDedupeKey(event, fallbackIndex++), event);
  }
  for (const event of live) {
    if (!belongsToSubtree(event, runIds, spawnId)) {
      continue;
    }
    const key = eventDedupeKey(event, fallbackIndex++);
    if (!merged.has(key)) {
      merged.set(key, event);
    }
  }
  return [...merged.values()].sort((left, right) => {
    const leftSeq = typeof left.threadSeq === 'number' ? left.threadSeq : Number.MAX_SAFE_INTEGER;
    const rightSeq =
      typeof right.threadSeq === 'number' ? right.threadSeq : Number.MAX_SAFE_INTEGER;
    return leftSeq - rightSeq;
  });
}
