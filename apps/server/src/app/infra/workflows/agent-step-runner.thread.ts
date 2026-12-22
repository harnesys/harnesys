import type { RunEventStore, RunRecord, SessionEvent } from 'harnesys';
import type { ThreadWorkState } from '../../domain/thread/local-executor.port.ts';
import { EMPTY_USAGE, usageOf } from './agent-step-runner.helpers.ts';
import type {
  WorkflowAgentStepRunnerDeps,
  WorkflowAgentStepUsage,
} from './agent-step-runner.types.ts';

export interface ThreadRunSnapshot {
  runId: string;
  record: RunRecord;
  events: SessionEvent[];
}

export interface ThreadInspection {
  workState: ThreadWorkState;
  snapshots: ThreadRunSnapshot[];
  usage: WorkflowAgentStepUsage;
}

function addUsage(
  target: WorkflowAgentStepUsage,
  next: WorkflowAgentStepUsage,
): WorkflowAgentStepUsage {
  return {
    modelCalls: target.modelCalls + next.modelCalls,
    inputTokens: target.inputTokens + next.inputTokens,
    outputTokens: target.outputTokens + next.outputTokens,
    cacheReadTokens: target.cacheReadTokens + next.cacheReadTokens,
    cacheWriteTokens: target.cacheWriteTokens + next.cacheWriteTokens,
    costUsd: target.costUsd + next.costUsd,
  };
}

async function rootRunIdsOf(
  eventsStore: RunEventStore,
  threadId: string,
  initialRunId: string,
  activeRunId: string | null,
): Promise<string[]> {
  const runIds = [initialRunId];
  const add = (runId: string) => {
    if (!runIds.includes(runId)) {
      runIds.push(runId);
    }
  };
  const threadEvents =
    typeof eventsStore.listByThread === 'function' ? await eventsStore.listByThread(threadId) : [];
  for (const event of threadEvents) {
    if (event.type !== 'user') {
      continue;
    }
    if (typeof event.runId === 'string' && event.runId.length > 0) {
      add(event.runId);
    }
  }
  if (activeRunId !== null) {
    add(activeRunId);
  }
  return runIds;
}

/**
 * Reads the hidden workflow thread after a root run settles: follow-up runs
 * woken by subagent settle reports or terminal exit reports belong to the same
 * workflow step and contribute to its final output and usage.
 */
export async function inspectThreadWork(
  deps: WorkflowAgentStepRunnerDeps,
  orgId: string,
  threadId: string,
  initialRecord: RunRecord,
  initialRunId: string,
): Promise<ThreadInspection> {
  const eventsStore = await deps.executor.events(orgId);
  const workState = await deps.executor.threadWorkState(orgId, threadId);
  const lifecycle = await deps.executor.lifecycle(orgId);
  const runIds = await rootRunIdsOf(eventsStore, threadId, initialRunId, workState.activeRunId);
  const snapshots: ThreadRunSnapshot[] = [];
  let usage: WorkflowAgentStepUsage = { ...EMPTY_USAGE };
  for (const runId of runIds) {
    const record = runId === initialRunId ? initialRecord : await lifecycle.get(runId);
    if (record === null) {
      continue;
    }
    const events = await eventsStore.listByRun(runId);
    usage = addUsage(usage, usageOf(events));
    snapshots.push({ runId, record, events });
  }
  return { workState, snapshots, usage };
}

/** True while the thread still has an active run, spawned children, jobs, reports or queued input. */
export function hasPendingThreadWork(state: ThreadWorkState): boolean {
  return (
    state.activeRunId !== null ||
    state.runningSubagents > 0 ||
    state.runningBackgroundJobs > 0 ||
    state.queuedMessages > 0 ||
    state.pendingReports > 0
  );
}
