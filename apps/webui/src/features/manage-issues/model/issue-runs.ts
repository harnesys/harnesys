import type { IssueDispatchAgentState, RunSettledOutcome } from '@harnesys/contracts';
import type { IssueRecord } from '@harnesys/studio-shared';
import { issueWaitingForFreeRun } from './issue-assignment';
import { capacityWaitReason, issueReason } from './issue-reasons';

export type FailedRunOutcome = Extract<RunSettledOutcome, 'failed' | 'budget-exhausted'>;

export type IssueCardTone = 'live' | 'warn' | 'danger';

const RUNNING_DISPATCH_STATES: readonly IssueDispatchAgentState[] = [
  'queued',
  'running',
  'handoff',
];

export interface FailedRun {
  outcome: FailedRunOutcome;
  stopReason: string | null;
  settledAt: string | null;
}

function isFailedOutcome(outcome: RunSettledOutcome): outcome is FailedRunOutcome {
  return outcome === 'failed' || outcome === 'budget-exhausted';
}

export function failedLastRun(issue: IssueRecord): FailedRun | null {
  const run = issue.lastRun;
  if (!run || run.outcome === null || !isFailedOutcome(run.outcome)) {
    return null;
  }
  return {
    outcome: run.outcome,
    stopReason: run.stopReason,
    settledAt: run.settledAt,
  };
}

export function failedRunLabel(outcome: FailedRunOutcome): string {
  return outcome === 'budget-exhausted' ? 'budget exhausted' : 'failed';
}

export function issueCardTone(issue: IssueRecord, sessionRunning: boolean): IssueCardTone | null {
  const dispatch = issue.dispatch?.kind === 'agent' ? issue.dispatch : null;
  if (sessionRunning || (dispatch !== null && RUNNING_DISPATCH_STATES.includes(dispatch.state))) {
    return 'live';
  }
  if (
    dispatch?.state === 'needs_input' ||
    issueWaitingForFreeRun(issue) ||
    capacityWaitReason(issueReason(issue)) !== null
  ) {
    return 'warn';
  }
  if (dispatch?.state === 'blocked' || issue.blockedReason || failedLastRun(issue) !== null) {
    return 'danger';
  }
  return null;
}
