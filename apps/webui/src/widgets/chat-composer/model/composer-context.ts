import type { SessionEvent } from '@harnesys/studio-shared';
import { useRef } from 'react';
import {
  type MessageUsage,
  rollupUsage,
  type UsageRollup,
  useSessionStore,
} from '@/entities/session';
import {
  fillUsageWindow,
  generationUsages,
  lastModelStats,
  turnGenerationUsages,
} from './model-context';

export interface ComposerUsage {
  last: MessageUsage | null;
  run: UsageRollup;
  thread: UsageRollup;
  subagents: UsageRollup;
  stats: ReturnType<typeof lastModelStats>;
}

function nestedRunIds(events: SessionEvent[]): Set<string> {
  const ids = new Set<string>();
  for (const event of events) {
    if (
      event.type === 'agent.spawned' ||
      event.type === 'agent.completed' ||
      event.type === 'agent.failed'
    ) {
      ids.add(event.spawnId);
    } else if (
      event.type === 'map.item.started' ||
      event.type === 'map.item.completed' ||
      event.type === 'map.item.failed'
    ) {
      ids.add(event.workerId);
    }
  }
  return ids;
}

function partitionEvents(events: SessionEvent[]): {
  root: SessionEvent[];
  nested: SessionEvent[];
} {
  const nestedIds = nestedRunIds(events);
  const root: SessionEvent[] = [];
  const nested: SessionEvent[] = [];
  for (const event of events) {
    if (event.runId !== undefined && nestedIds.has(event.runId)) {
      nested.push(event);
    } else {
      root.push(event);
    }
  }
  return { root, nested };
}

const usageCache = new WeakMap<SessionEvent[], Map<number, ComposerUsage>>();

export function composerUsage(events: SessionEvent[], contextWindow: number): ComposerUsage {
  const byWindow = usageCache.get(events);
  const cached = byWindow?.get(contextWindow);
  if (cached !== undefined) {
    return cached;
  }
  const { root, nested } = partitionEvents(events);
  const rootUsages = generationUsages(root);
  const usage: ComposerUsage = {
    last: fillUsageWindow(rootUsages.at(-1) ?? null, contextWindow),
    run: rollupUsage(turnGenerationUsages(root)),
    thread: rollupUsage(rootUsages),
    subagents: rollupUsage(generationUsages(nested)),
    stats: lastModelStats(root),
  };
  if (byWindow !== undefined) {
    byWindow.set(contextWindow, usage);
  } else {
    usageCache.set(events, new Map([[contextWindow, usage]]));
  }
  return usage;
}

const EMPTY_EVENTS: SessionEvent[] = [];

function sameUsage(left: MessageUsage | null, right: MessageUsage | null): boolean {
  if (left === right) {
    return true;
  }
  if (!left || !right) {
    return false;
  }
  return (
    left.model === right.model &&
    left.promptTokens === right.promptTokens &&
    left.generatedTokens === right.generatedTokens &&
    left.contextTokens === right.contextTokens &&
    left.durationMs === right.durationMs &&
    left.cacheReadTokens === right.cacheReadTokens &&
    left.cacheWriteTokens === right.cacheWriteTokens &&
    left.reasoningTokens === right.reasoningTokens &&
    left.costUsd === right.costUsd &&
    left.pricingSource === right.pricingSource &&
    left.steps === right.steps
  );
}

function sameRollup(left: UsageRollup, right: UsageRollup): boolean {
  return (
    left.promptTokens === right.promptTokens &&
    left.generatedTokens === right.generatedTokens &&
    left.cacheReadTokens === right.cacheReadTokens &&
    left.cacheWriteTokens === right.cacheWriteTokens &&
    left.reasoningTokens === right.reasoningTokens &&
    left.durationMs === right.durationMs &&
    left.costUsd === right.costUsd &&
    left.priced === right.priced &&
    left.calls === right.calls &&
    left.steps === right.steps
  );
}

function sameComposerUsage(left: ComposerUsage, right: ComposerUsage): boolean {
  if (left === right) {
    return true;
  }
  if (!sameUsage(left.last, right.last)) {
    return false;
  }
  if (
    !sameRollup(left.run, right.run) ||
    !sameRollup(left.thread, right.thread) ||
    !sameRollup(left.subagents, right.subagents)
  ) {
    return false;
  }
  if (left.stats === right.stats) {
    return true;
  }
  if (!left.stats || !right.stats) {
    return false;
  }
  return (
    left.stats.tools === right.stats.tools &&
    left.stats.deferredPending === right.stats.deferredPending &&
    left.stats.systemChars === right.stats.systemChars &&
    left.stats.plan === right.stats.plan
  );
}

/** Stable composer usage; subagent/tool progress events that do not change
 * token rollups or the last request plan do not trigger a composer re-render. */
export function useComposerUsage(threadId: string | null, contextWindow: number): ComposerUsage {
  const cache = useRef<{ usage: ComposerUsage; result: ComposerUsage } | null>(null);
  return useSessionStore((state) => {
    const events = threadId ? (state.events[threadId] ?? EMPTY_EVENTS) : EMPTY_EVENTS;
    const usage = composerUsage(events, contextWindow);
    const prev = cache.current;
    if (prev !== null && sameComposerUsage(prev.usage, usage)) {
      return prev.result;
    }
    cache.current = { usage, result: usage };
    return usage;
  });
}
