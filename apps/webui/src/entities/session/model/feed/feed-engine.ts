import type { SessionEvent } from '@harnesys/studio-shared';
import { mapSnapshot } from './feed-map-snapshot';
import { createMapFold, mapProcess } from './feed-maps';
import {
  createPlacementCursor,
  createRunFold,
  type PlacementCursor,
  runProcess,
} from './feed-run-fold';
import { runSnapshot } from './feed-run-publish';
import {
  createSpawnFold,
  spawnProcess,
  spawnProcessOwned,
  spawnSettleFromReport,
  spawnSnapshot,
} from './feed-spawns';
import type { FeedDecision, SpawnSeenAt, ThreadFeed } from './feed-types';
import { hiddenWorkflowStartedEventIds } from './workflow-run-events';

interface ThreadFold {
  placementCursor: PlacementCursor;
  spawns: ReturnType<typeof createSpawnFold>;
  maps: ReturnType<typeof createMapFold>;
  runs: ReturnType<typeof createRunFold>;
  nextIndex: number;
  hiddenStarted: Set<string>;
}

const folds = new Map<string, ThreadFold>();

export function feedDrop(threadIds: string[]): void {
  for (const id of threadIds) {
    folds.delete(id);
  }
}

export function feedClearAll(): void {
  folds.clear();
}

export function feedHasFold(threadId: string): boolean {
  return folds.has(threadId);
}

function createFold(placementCursor: PlacementCursor): ThreadFold {
  return {
    placementCursor,
    spawns: createSpawnFold(),
    maps: createMapFold(),
    runs: createRunFold(placementCursor),
    nextIndex: 0,
    hiddenStarted: new Set<string>(),
  };
}

function processEvent(
  fold: ThreadFold,
  ev: SessionEvent,
  seenAt: SpawnSeenAt,
  advance: boolean,
): void {
  const index = fold.nextIndex;
  if (advance) {
    fold.nextIndex += 1;
  }
  if (
    ev.type === 'user' &&
    ev.clientEventId !== undefined &&
    fold.hiddenStarted.has(ev.clientEventId)
  ) {
    return;
  }
  spawnSettleFromReport(fold.spawns, ev, seenAt);
  if (
    (ev.type === 'agent.spawned' || ev.type === 'agent.completed' || ev.type === 'agent.failed') &&
    ev.delegated === true
  ) {
    spawnProcess(fold.spawns, ev, seenAt);
    return;
  }
  const runId = ev.runId ?? '';
  if (fold.spawns.spawnIds.has(runId)) {
    spawnProcessOwned(fold.spawns, ev, runId, seenAt);
    return;
  }
  if (ev.type === 'agent.spawned' || ev.type === 'agent.completed' || ev.type === 'agent.failed') {
    spawnProcess(fold.spawns, ev, seenAt);
  }
  if (mapProcess(fold.maps, ev, fold.spawns.spawnIds, seenAt)) {
    return;
  }
  runProcess(fold.runs, ev, index);
}

function snapshot(fold: ThreadFold): ThreadFeed {
  return {
    runs: runSnapshot(fold.runs),
    spawns: spawnSnapshot(fold.spawns),
    maps: mapSnapshot(fold.maps),
  };
}

function rebuild(
  fold: ThreadFold,
  events: SessionEvent[],
  seenAt: SpawnSeenAt,
  hiddenStarted: Set<string>,
): ThreadFeed {
  fold.placementCursor.lastSelectedNodeId = null;
  fold.spawns = createSpawnFold();
  fold.maps = createMapFold();
  fold.runs = createRunFold(fold.placementCursor);
  fold.nextIndex = 0;
  fold.hiddenStarted = hiddenStarted;
  for (const ev of events) {
    processEvent(fold, ev, seenAt, true);
  }
  return snapshot(fold);
}

function sameSet(left: Set<string>, right: Set<string>): boolean {
  if (left.size !== right.size) {
    return false;
  }
  for (const value of left) {
    if (!right.has(value)) {
      return false;
    }
  }
  return true;
}

function isWorkflowRunLifecycleEvent(ev: SessionEvent): boolean {
  if (ev.type !== 'user' || typeof ev.clientEventId !== 'string') {
    return false;
  }
  return (
    ev.clientEventId.startsWith('workflow-run-started:') ||
    ev.clientEventId.startsWith('workflow-run-settled:')
  );
}

function decisionsAffectHiddenWorkflow(decisions: readonly FeedDecision[]): boolean {
  for (const decision of decisions) {
    if (decision.replaces || isWorkflowRunLifecycleEvent(decision.ev)) {
      return true;
    }
  }
  return false;
}

export function feedUpdate(
  threadId: string,
  events: SessionEvent[],
  seenAt: SpawnSeenAt,
  decisions: FeedDecision[] | null,
  prunedBefore = 0,
): ThreadFeed {
  let fold = folds.get(threadId);
  if (!fold) {
    fold = createFold(createPlacementCursor());
    folds.set(threadId, fold);
    return rebuild(fold, events, seenAt, hiddenWorkflowStartedEventIds(events));
  }
  if (!decisions) {
    return rebuild(fold, events, seenAt, hiddenWorkflowStartedEventIds(events));
  }
  if (prunedBefore > 0 || decisionsAffectHiddenWorkflow(decisions)) {
    const hiddenStarted = hiddenWorkflowStartedEventIds(events);
    if (!sameSet(fold.hiddenStarted, hiddenStarted)) {
      return rebuild(fold, events, seenAt, hiddenStarted);
    }
  }
  if (prunedBefore > 0) {
    fold.nextIndex = Math.max(0, fold.nextIndex - prunedBefore);
  }
  for (const decision of decisions) {
    if (decision.replaces || (!decision.merged && fold.nextIndex !== decision.index)) {
      return rebuild(fold, events, seenAt, hiddenWorkflowStartedEventIds(events));
    }
    processEvent(fold, decision.ev, seenAt, !decision.merged);
  }
  return snapshot(fold);
}
