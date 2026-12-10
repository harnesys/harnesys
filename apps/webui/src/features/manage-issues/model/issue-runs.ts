import type { RunSettledOutcome } from '@harnesys/contracts';
import type { IssueRecord } from '@harnesys/studio-shared';

export type FailedRunOutcome = Extract<RunSettledOutcome, 'failed' | 'budget-exhausted'>;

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
