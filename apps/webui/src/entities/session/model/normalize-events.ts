import { isMemoryUsagePurpose } from '@harnesys/contracts';
import type { SessionEvent } from '@harnesys/studio-shared';
import { coalesceStreamDeltas } from './coalesce-events';

type StreamDeltaType = 'text-delta' | 'reasoning-delta';

const STREAM_DELTA_TYPES: readonly StreamDeltaType[] = ['text-delta', 'reasoning-delta'];

function usagePartsByRun(
  events: readonly SessionEvent[],
  type: StreamDeltaType,
): Map<string, string[]> {
  const byRun = new Map<string, string[]>();
  for (const event of events) {
    if (event.type !== 'model.usage' || isMemoryUsagePurpose(event.purpose)) {
      continue;
    }
    const text = (type === 'text-delta' ? event.text : event.reasoning) ?? '';
    if (text === '' || event.runId === undefined) {
      continue;
    }
    const list = byRun.get(event.runId) ?? [];
    list.push(text);
    byRun.set(event.runId, list);
  }
  return byRun;
}

function liveDeltasByRun(
  events: readonly SessionEvent[],
  type: StreamDeltaType,
): Map<string, number[]> {
  const byRun = new Map<string, number[]>();
  for (const [index, event] of events.entries()) {
    if (event.type !== type || event.seq !== undefined || event.runId === undefined) {
      continue;
    }
    const list = byRun.get(event.runId) ?? [];
    list.push(index);
    byRun.set(event.runId, list);
  }
  return byRun;
}

function deltaText(events: readonly SessionEvent[], index: number): string {
  const event = events[index];
  return event?.type === 'text-delta' || event?.type === 'reasoning-delta' ? event.text : '';
}

function addCoveredIndexes(
  dropped: Set<number>,
  indexes: number[],
  texts: string[],
  usage: string[],
): void {
  const liveText = texts.join('');
  const usageText = usage.join('');
  if (
    liveText === '' ||
    usageText.startsWith(liveText) ||
    usage.some((text) => text.startsWith(liveText))
  ) {
    for (const index of indexes) {
      dropped.add(index);
    }
    return;
  }
  if (!liveText.startsWith(usageText)) {
    return;
  }
  let matched = '';
  for (const [offset, index] of indexes.entries()) {
    const next = matched + (texts[offset] ?? '');
    if (!usageText.startsWith(next)) {
      break;
    }
    dropped.add(index);
    matched = next;
  }
}

function coveredLiveDeltas(events: readonly SessionEvent[]): Set<number> {
  const dropped = new Set<number>();
  for (const type of STREAM_DELTA_TYPES) {
    const usageByRun = usagePartsByRun(events, type);
    const liveByRun = liveDeltasByRun(events, type);
    for (const [runId, indexes] of liveByRun) {
      const usage = usageByRun.get(runId);
      if (usage === undefined || usage.length === 0) {
        continue;
      }
      addCoveredIndexes(
        dropped,
        indexes,
        indexes.map((index) => deltaText(events, index)),
        usage,
      );
    }
  }
  return dropped;
}

function dropCoveredLiveDeltas(events: SessionEvent[]): SessionEvent[] {
  const dropped = coveredLiveDeltas(events);
  return dropped.size === 0 ? events : events.filter((_, index) => !dropped.has(index));
}

export function normalizeThreadEvents(events: SessionEvent[]): SessionEvent[] {
  const coalesced = coalesceStreamDeltas(dropCoveredLiveDeltas(events));
  let lastStats = -1;
  for (let index = coalesced.length - 1; index >= 0; index -= 1) {
    if (coalesced[index]?.type === 'model.stats') {
      lastStats = index;
      break;
    }
  }
  if (lastStats === -1) {
    return coalesced;
  }
  return coalesced.filter((event, index) => event.type !== 'model.stats' || index === lastStats);
}
