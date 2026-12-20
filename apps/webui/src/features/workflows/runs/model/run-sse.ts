import type {
  GetWorkflowRunResponse,
  WorkflowHumanTask,
  WorkflowOutcome,
  WorkflowRun,
  WorkflowRunSseFrame,
  WorkflowStep,
  WorkflowTerminalRunStatus,
} from '@harnesys/contracts';
import { applyWorkflowEvent } from './run-sse-event';
import type {
  RunSseApplyResult,
  RunSseEffect,
  RunSseResyncReason,
  RunSseWorkingState,
  RunStreamState,
} from './run-sse-types';

export type {
  RunSseApplyResult,
  RunSseEffect,
  RunSseResyncReason,
  RunStreamState,
} from './run-sse-types';
export { RUN_SSE_MAX_BATCH } from './run-sse-types';

interface SnapshotFrame {
  run: WorkflowRun;
  steps: WorkflowStep[];
  humanTasks: WorkflowHumanTask[];
}

export function emptyRunStreamState(): RunStreamState {
  return {
    run: null,
    steps: [],
    humanTasks: [],
    amendments: [],
    artifacts: [],
    events: [],
    lastSeq: 0,
    resyncReason: null,
    resyncCount: 0,
  };
}

export function mergeRunQueryData(
  state: RunStreamState,
  data: GetWorkflowRunResponse,
): RunStreamState {
  return {
    ...state,
    run: data.run,
    steps: [...data.steps],
    humanTasks: [...data.humanTasks],
    amendments: [...data.amendments],
    artifacts: [...data.artifacts],
  };
}

function toWorking(state: RunStreamState): RunSseWorkingState {
  return {
    run: state.run,
    steps: new Map(state.steps.map((step) => [step.pathKey, step] as const)),
    humanTasks: new Map(state.humanTasks.map((task) => [task.id, task] as const)),
    amendments: [...state.amendments],
    artifacts: [...state.artifacts],
    events: [...state.events],
    lastSeq: state.lastSeq,
    resyncReason: state.resyncReason,
    resyncCount: state.resyncCount,
  };
}

function fromWorking(working: RunSseWorkingState): RunStreamState {
  return {
    run: working.run,
    steps: [...working.steps.values()],
    humanTasks: [...working.humanTasks.values()],
    amendments: working.amendments,
    artifacts: working.artifacts,
    events: working.events,
    lastSeq: working.lastSeq,
    resyncReason: working.resyncReason,
    resyncCount: working.resyncCount,
  };
}

function applySnapshot(working: RunSseWorkingState, frame: SnapshotFrame): void {
  if (working.run !== null && working.run.id !== frame.run.id) {
    return;
  }
  working.run = frame.run;
  working.steps = new Map(frame.steps.map((step) => [step.pathKey, step] as const));
  working.humanTasks = new Map(frame.humanTasks.map((task) => [task.id, task] as const));
}

function applyResync(
  working: RunSseWorkingState,
  frame: { latestSeq: number; reason: RunSseResyncReason },
  effects: RunSseEffect[],
): void {
  working.lastSeq = Math.max(working.lastSeq, frame.latestSeq);
  working.resyncReason = frame.reason;
  working.resyncCount += 1;
  effects.push({ kind: 'reconnect', fromSeq: working.lastSeq });
}

interface SettledFrame {
  status: WorkflowTerminalRunStatus;
  outcome: WorkflowOutcome;
  run?: WorkflowRun;
}

function applySettled(
  working: RunSseWorkingState,
  frame: SettledFrame,
  effects: RunSseEffect[],
): void {
  if (frame.run !== undefined) {
    working.run = frame.run;
  } else if (working.run !== null) {
    working.run = { ...working.run, status: frame.status, outcome: frame.outcome };
  }
  effects.push({ kind: 'settled', status: frame.status, outcome: frame.outcome });
}

function applyFrame(
  working: RunSseWorkingState,
  frame: WorkflowRunSseFrame,
  effects: RunSseEffect[],
): void {
  switch (frame.kind) {
    case 'snapshot':
      applySnapshot(working, frame);
      return;
    case 'event':
      applyWorkflowEvent(working, frame.event, effects);
      return;
    case 'resync':
      applyResync(working, frame, effects);
      return;
    case 'settled':
      applySettled(working, frame, effects);
      return;
    default:
      return;
  }
}

function dedupeEffects(effects: readonly RunSseEffect[]): RunSseEffect[] {
  let sync = false;
  let reconnectFrom: number | null = null;
  let settled: Extract<RunSseEffect, { kind: 'settled' }> | null = null;
  for (const effect of effects) {
    if (effect.kind === 'sync') {
      sync = true;
    } else if (effect.kind === 'reconnect') {
      reconnectFrom =
        reconnectFrom === null ? effect.fromSeq : Math.max(reconnectFrom, effect.fromSeq);
    } else {
      settled = effect;
    }
  }
  const result: RunSseEffect[] = [];
  if (sync) {
    result.push({ kind: 'sync' });
  }
  if (reconnectFrom !== null) {
    result.push({ kind: 'reconnect', fromSeq: reconnectFrom });
  }
  if (settled !== null) {
    result.push(settled);
  }
  return result;
}

/** Applies an ordered batch of SSE frames with single-pass map updates and deduped effects. */
export function applyRunSseBatch(
  state: RunStreamState,
  frames: readonly WorkflowRunSseFrame[],
): RunSseApplyResult {
  if (frames.length === 0) {
    return { state, effects: [] };
  }
  const working = toWorking(state);
  const effects: RunSseEffect[] = [];
  for (const frame of frames) {
    applyFrame(working, frame, effects);
  }
  return { state: fromWorking(working), effects: dedupeEffects(effects) };
}

export function applyRunSseFrame(
  state: RunStreamState,
  frame: WorkflowRunSseFrame,
): RunSseApplyResult {
  return applyRunSseBatch(state, [frame]);
}
