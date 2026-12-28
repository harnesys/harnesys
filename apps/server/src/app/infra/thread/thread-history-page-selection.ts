import type { SessionEvent } from 'harnesys';
import type { ThreadHistorySlice } from '../../domain/thread/thread-history-page.port.ts';
import type { RunEventRow } from '../runtime/run-event-rows.ts';

export interface TrimmedEvents {
  events: SessionEvent[];
  trimmed: boolean;
}

interface SizedEvent {
  event: SessionEvent;
  size: number;
}

export function minMaxThreadSeqOf(rows: readonly RunEventRow[]): {
  minThreadSeq: number;
  maxThreadSeq: number;
} {
  if (rows.length === 0) {
    return { minThreadSeq: 0, maxThreadSeq: 0 };
  }
  let min = Number.POSITIVE_INFINITY;
  let max = 0;
  for (const row of rows) {
    min = Math.min(min, row.thread_seq);
    max = Math.max(max, row.thread_seq);
  }
  return { minThreadSeq: min, maxThreadSeq: max };
}

export function minMaxEventSeqOf(events: readonly SessionEvent[]): {
  minThreadSeq: number;
  maxThreadSeq: number;
} {
  if (events.length === 0) {
    return { minThreadSeq: 0, maxThreadSeq: 0 };
  }
  let min = Number.POSITIVE_INFINITY;
  let max = 0;
  for (const event of events) {
    const seq = event.threadSeq ?? 0;
    min = Math.min(min, seq);
    max = Math.max(max, seq);
  }
  return { minThreadSeq: min, maxThreadSeq: max };
}

function arrayBytes(sizes: readonly number[]): number {
  let total = 2;
  for (const size of sizes) {
    total += size + 1;
  }
  return sizes.length > 0 ? total - 1 : total;
}

interface EventGroup {
  items: SizedEvent[];
  bytes: number;
  pinnedBytes: number;
}

const PINNED_HISTORY_TYPES = new Set(['agent.spawned', 'agent.completed', 'agent.failed']);

function isPinnedHistoryEvent(event: SessionEvent): boolean {
  return PINNED_HISTORY_TYPES.has(event.type);
}

function groupSizedEvents(sized: readonly SizedEvent[]): EventGroup[] {
  const groups = new Map<string, EventGroup>();
  for (const item of sized) {
    const key = item.event.runId ?? `threadSeq:${item.event.threadSeq ?? 0}`;
    let group = groups.get(key);
    if (group === undefined) {
      group = { items: [], bytes: 0, pinnedBytes: 0 };
      groups.set(key, group);
    }
    group.items.push(item);
    group.bytes += item.size + 1;
    if (isPinnedHistoryEvent(item.event)) {
      group.pinnedBytes += item.size + 1;
    }
  }
  return [...groups.values()];
}

function removeLeadingGroups(
  groups: readonly EventGroup[],
  maxBytes: number,
  total: number,
): { removed: Set<SizedEvent>; total: number } {
  const removed = new Set<SizedEvent>();
  let groupAt = 0;
  let remaining = total;
  while (remaining > maxBytes && groups.length - groupAt > 1) {
    const group = groups[groupAt];
    if (group !== undefined) {
      // Subagent lifecycle markers can carry a run id older than the events
      // around them; trimming that run must not erase the spawn/complete pair,
      // otherwise the parent feed stays stuck showing an active subagent.
      for (const item of group.items) {
        if (!isPinnedHistoryEvent(item.event)) {
          removed.add(item);
        }
      }
      remaining -= group.bytes - group.pinnedBytes;
    }
    groupAt += 1;
  }
  return { removed, total: remaining };
}

export function trimEventsToBytes(events: SessionEvent[], maxBytes: number): TrimmedEvents {
  const sized: SizedEvent[] = events.map((event) => ({
    event,
    size: Buffer.byteLength(JSON.stringify(event)),
  }));
  let total = arrayBytes(sized.map((item) => item.size));
  if (total <= maxBytes) {
    return { events, trimmed: false };
  }
  const grouped = removeLeadingGroups(groupSizedEvents(sized), maxBytes, total);
  total = grouped.total;
  const kept =
    grouped.removed.size === 0 ? sized : sized.filter((item) => !grouped.removed.has(item));
  let cut = 0;
  while (total > maxBytes && kept.length - cut > 1) {
    total -= (kept[cut]?.size ?? 0) + 1;
    cut += 1;
  }
  const keptEvents = kept.slice(cut).map((item) => item.event);
  return { events: keptEvents, trimmed: keptEvents.length < sized.length };
}

export function emptySlice(
  firstUserThreadSeq: number | null,
  waitingForProfileId: string | undefined,
): ThreadHistorySlice {
  return {
    events: [],
    minThreadSeq: 0,
    maxThreadSeq: 0,
    hasMoreBefore: false,
    hasMoreAfter: false,
    hiddenRunsBefore: 0,
    firstUserThreadSeq,
    waitingForProfileId,
    complete: true,
  };
}

export function dedupe(values: readonly number[]): number[] {
  return [...new Set(values)];
}
