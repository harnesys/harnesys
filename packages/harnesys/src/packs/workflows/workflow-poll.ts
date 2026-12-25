import {
  type GetWorkflowRunResponse,
  isTerminalWorkflowRunStatus,
  type WorkflowRunStatus,
} from '@harnesys/contracts';
import { withPollObservations } from '../../domain/poll-guard.ts';

export const WORKFLOW_RUN_ADMIN_TOOL = 'workflow_run_admin';

interface WorkflowPollState {
  run: {
    id: string;
    status: WorkflowRunStatus;
    waitingReason?: string | null;
    stopReason?: string | null;
    verdict?: string | null;
    usage?: {
      steps?: number;
      tokens?: number;
      agentCalls?: number;
    };
  };
  steps: ReadonlyArray<{
    pathKey: string;
    status: string;
    currentAttempt?: number;
    settledAt?: string | null;
  }>;
  humanTasks: ReadonlyArray<{
    id: string;
    status: string;
  }>;
}

function workflowStateOf(result: WorkflowPollState): string {
  const run = result.run;
  const steps = [...result.steps]
    .map(
      (step) =>
        `${step.pathKey}:${step.status}:${step.currentAttempt ?? 0}:${step.settledAt ?? ''}`,
    )
    .sort()
    .join('|');
  const humanTasks = [...result.humanTasks]
    .map((task) => `${task.id}:${task.status}`)
    .sort()
    .join('|');
  return [
    run.status,
    run.waitingReason ?? '',
    run.stopReason ?? '',
    run.verdict ?? '',
    run.usage?.steps ?? 0,
    run.usage?.tokens ?? 0,
    run.usage?.agentCalls ?? 0,
    steps,
    humanTasks,
  ].join(';');
}

export function workflowStatusPollMessage(runId: string, status: WorkflowRunStatus): string {
  return `poll_loop_denied: workflow run ${runId} is still ${status} and no observable state changed since the last check. Do not poll workflow_run_admin action "status" — continue independent work or end your turn; the workflow settle report wakes you when the run finishes.`;
}

export function withWorkflowStatusPoll<T extends object>(
  output: T,
  result: WorkflowPollState & Pick<GetWorkflowRunResponse, 'run'>,
): T {
  if (isTerminalWorkflowRunStatus(result.run.status)) {
    return output;
  }
  return withPollObservations(output, [
    {
      target: result.run.id,
      state: workflowStateOf(result),
      message: workflowStatusPollMessage(result.run.id, result.run.status),
    },
  ]);
}

interface WorkflowEventsPollResult {
  runId: string;
  events: ReadonlyArray<{ seq?: number }>;
  latestSeq: number;
  nextFromSeq: number | null;
}

function eventsStateOf(result: WorkflowEventsPollResult): string {
  const firstSeq = result.events[0]?.seq ?? 'none';
  const lastSeq = result.events[result.events.length - 1]?.seq ?? 'none';
  return `${result.latestSeq}:${result.nextFromSeq ?? 'null'}:${result.events.length}:${firstSeq}:${lastSeq}`;
}

export function workflowEventsPollMessage(runId: string, fromSeq: number): string {
  return `poll_loop_denied: workflow_run_admin action "events" for run ${runId} from seq ${fromSeq} returned the same journal page as the previous check. Do not poll workflow_run_admin action "events" — read workflow_run_admin action "status" for the current snapshot, continue independent work, or end your turn; the workflow settle report wakes you when the run finishes.`;
}

export function withWorkflowEventsPoll<T extends WorkflowEventsPollResult>(
  result: T,
  fromSeq = 0,
): T {
  return withPollObservations(result, [
    {
      target: `${result.runId}:from=${fromSeq}`,
      state: eventsStateOf(result),
      message: workflowEventsPollMessage(result.runId, fromSeq),
    },
  ]);
}
