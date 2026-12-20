import type {
  WorkflowAmendment,
  WorkflowArtifact,
  WorkflowEvent,
  WorkflowHumanTask,
  WorkflowOutcome,
  WorkflowRun,
  WorkflowStep,
  WorkflowTerminalRunStatus,
} from '@harnesys/contracts';

export const RUN_SSE_MAX_BATCH = 200;

export type RunSseResyncReason = 'gap' | 'ahead' | 'slow' | 'dropped';

export interface RunStreamState {
  run: WorkflowRun | null;
  steps: WorkflowStep[];
  humanTasks: WorkflowHumanTask[];
  amendments: WorkflowAmendment[];
  artifacts: WorkflowArtifact[];
  events: WorkflowEvent[];
  lastSeq: number;
  resyncReason: RunSseResyncReason | null;
  resyncCount: number;
}

export type RunSseEffect =
  | { kind: 'refetch' }
  | { kind: 'reconnect'; fromSeq: number }
  | { kind: 'settled'; status: WorkflowTerminalRunStatus; outcome: WorkflowOutcome };

export interface RunSseApplyResult {
  state: RunStreamState;
  effects: RunSseEffect[];
}

export interface RunSseWorkingState {
  run: WorkflowRun | null;
  steps: Map<string, WorkflowStep>;
  humanTasks: Map<string, WorkflowHumanTask>;
  amendments: WorkflowAmendment[];
  artifacts: WorkflowArtifact[];
  events: WorkflowEvent[];
  lastSeq: number;
  resyncReason: RunSseResyncReason | null;
  resyncCount: number;
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
