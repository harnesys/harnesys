import type { SessionEvent } from '@harnesys/studio-shared';
import { LIVE_TAIL_ANCHORS } from '@/shared/config/constants';
import { isToolInputStream, mergeDeltaContinuation, mergeIncomingEvent } from './coalesce-events';
import { eventIdentityKeys, stableEventKey } from './event-keys';
import type { FeedDecision } from './feed/feed-types';
import { TERMINAL_EVENT_TYPES } from './session-types';
export interface ThreadLog {
  events: SessionEvent[];
  seenAt: Record<string, number>;
  seqCeil: Record<string, number>;
  tailCap?: number;
}
export type ApplyIncomingResult = ThreadLog & {
  accepted: number;
  immediateEpoch: boolean;
  trimmed: boolean;
};
interface TrimmedTail {
  events: SessionEvent[];
  removed: SessionEvent[];
}
const TAIL_ANCHOR_TYPES = new Set([
  ...TERMINAL_EVENT_TYPES,
  'ask',
  'wait.started',
  'hitl.answer',
  'wait.resumed',
]);
function isCoalescedStream(event: SessionEvent): boolean {
  return (
    event.type === 'text-delta' || event.type === 'reasoning-delta' || isToolInputStream(event)
  );
}
function trimTail(events: SessionEvent[], max: number): TrimmedTail {
  const start = events.length - max;
  const keep = new Set<number>();
  for (let index = start; index < events.length; index += 1) {
    keep.add(index);
  }
  let anchors = 0;
  for (let index = start - 1; index >= 0 && anchors < LIVE_TAIL_ANCHORS; index -= 1) {
    const event = events[index];
    if (event === undefined || !TAIL_ANCHOR_TYPES.has(event.type)) {
      continue;
    }
    keep.add(index);
    anchors += 1;
  }
  return {
    events: events.filter((_, index) => keep.has(index)),
    removed: events.filter((_, index) => !keep.has(index)),
  };
}

function capTail(
  events: SessionEvent[],
  seenAt: Record<string, number>,
  tailCap: number | undefined,
): TrimmedTail & { seenAt: Record<string, number> } {
  if (tailCap === undefined || events.length <= tailCap) {
    return { events, removed: [], seenAt };
  }
  const trimmed = trimTail(events, tailCap);
  let pruned = seenAt;
  for (const event of trimmed.removed) {
    const key = stableEventKey(event);
    if (key === undefined || pruned[key] === undefined) {
      continue;
    }
    if (pruned === seenAt) {
      pruned = { ...seenAt };
    }
    delete pruned[key];
  }
  return { ...trimmed, seenAt: pruned };
}
const identityIndexCache = new WeakMap<SessionEvent[], Map<string, number>>();

function buildIdentityIndex(events: SessionEvent[]): Map<string, number> {
  const lookup = new Map<string, number>();
  for (const [index, ev] of events.entries()) {
    for (const key of eventIdentityKeys(ev)) {
      lookup.set(key, index);
    }
  }
  return lookup;
}

function takeIdentityIndex(events: SessionEvent[]): Map<string, number> | undefined {
  const existing = identityIndexCache.get(events);
  if (existing !== undefined) {
    identityIndexCache.delete(events);
  }
  return existing;
}

function indexOfIdentity(lookup: Map<string, number>, event: SessionEvent): number {
  for (const key of eventIdentityKeys(event)) {
    const candidate = lookup.get(key);
    if (candidate !== undefined) {
      return candidate;
    }
  }
  return -1;
}

function rememberIdentity(lookup: Map<string, number>, event: SessionEvent, index: number): void {
  for (const key of eventIdentityKeys(event)) {
    lookup.set(key, index);
  }
}

// Two transports of one persisted event carry different identity fields
// (optimistic has only clientEventId, sync omits runId/seq), so a copy matches
// an existing row on any shared identity, not only on the preferred key.
function placeEvent(
  list: SessionEvent[],
  lookup: Map<string, number>,
  event: SessionEvent,
  sink: FeedDecision[] | undefined,
): void {
  const index = indexOfIdentity(lookup, event);
  if (index === -1) {
    list.push(event);
    sink?.push({ ev: event, merged: false, index: list.length - 1 });
    rememberIdentity(lookup, event, list.length - 1);
    return;
  }
  const merged = mergeIncomingEvent(list[index], event);
  list[index] = merged;
  sink?.push({ ev: event, merged: true, index, replaces: true });
  rememberIdentity(lookup, merged, index);
}

function appendStreamEvent(
  list: SessionEvent[],
  event: SessionEvent,
  sink: FeedDecision[] | undefined,
  lookup: Map<string, number> | undefined,
): 'merged' | 'pushed' {
  const tail = list[list.length - 1];
  const merged = tail === undefined ? null : mergeDeltaContinuation(tail, event);
  if (merged === null) {
    list.push(event);
    const index = list.length - 1;
    sink?.push({ ev: event, merged: false, index });
    if (lookup !== undefined) {
      rememberIdentity(lookup, event, index);
    }
    return 'pushed';
  }
  const index = list.length - 1;
  list[index] = merged;
  sink?.push({ ev: event, merged: true, index });
  if (lookup !== undefined) {
    rememberIdentity(lookup, merged, index);
  }
  return 'merged';
}

export function applyIncomingEvents(
  current: ThreadLog,
  incoming: SessionEvent[],
  now: number,
  sink?: FeedDecision[],
): ApplyIncomingResult {
  let events = current.events;
  let eventsCopy: SessionEvent[] | undefined;
  let seqCeil = current.seqCeil;
  let seqCopy: Record<string, number> | undefined;
  let seenAt = current.seenAt;
  let seenCopy: Record<string, number> | undefined;
  let accepted = 0;
  let immediateEpoch = false;
  let lookup: Map<string, number> | undefined;
  const workingEvents = (): SessionEvent[] => {
    if (eventsCopy === undefined) {
      eventsCopy = current.events.slice();
      events = eventsCopy;
      lookup = takeIdentityIndex(current.events);
    }
    return eventsCopy;
  };
  const identityLookup = (): Map<string, number> => {
    const list = workingEvents();
    if (lookup === undefined) {
      lookup = buildIdentityIndex(list);
    }
    return lookup;
  };
  const copySeen = (): Record<string, number> => {
    if (seenCopy === undefined) {
      seenCopy = { ...current.seenAt };
      seenAt = seenCopy;
    }
    return seenCopy;
  };
  for (const event of incoming) {
    if (
      event.runId !== undefined &&
      event.seq !== undefined &&
      event.seq <= (seqCeil[event.runId] ?? 0)
    ) {
      continue;
    }
    if (event.runId !== undefined && event.seq !== undefined) {
      if (seqCopy === undefined) {
        seqCopy = { ...current.seqCeil };
        seqCeil = seqCopy;
      }
      seqCeil[event.runId] = event.seq;
    }
    accepted += 1;
    if (isCoalescedStream(event)) {
      if (appendStreamEvent(workingEvents(), event, sink, lookup) === 'merged') {
        continue;
      }
    } else {
      placeEvent(workingEvents(), identityLookup(), event, sink);
    }
    immediateEpoch = true;
    rememberSeen(event, now, copySeen);
  }
  const capped = capTail(events, seenAt, current.tailCap);
  const trimmed = capped.events !== events;
  if (lookup !== undefined && !trimmed) {
    identityIndexCache.set(capped.events, lookup);
  }
  return {
    events: capped.events,
    seenAt: capped.seenAt,
    seqCeil,
    accepted,
    immediateEpoch,
    trimmed,
  };
}
function rememberSeen(event: SessionEvent, now: number, copy: () => Record<string, number>): void {
  const key = stableEventKey(event);
  if (key === undefined) {
    return;
  }
  const seen = copy();
  if (seen[key] === undefined) {
    seen[key] = now;
  }
}
