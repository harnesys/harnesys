import type { SessionEvent } from 'harnesys';
import type { IssueRunOutcomeKind } from '../../domain/issue/issue-events.port.ts';

export type { IssueRunOutcomeKind } from '../../domain/issue/issue-events.port.ts';

export interface IssueRunOutcome {
  kind: IssueRunOutcomeKind;
  message?: string;
  code?: string;
}

export function issueRunOutcomeOf(events: readonly SessionEvent[]): IssueRunOutcome | null {
  let budgetExhausted: IssueRunOutcome | null = null;
  let failed: IssueRunOutcome | null = null;
  let cancelled: IssueRunOutcome | null = null;
  let completed: IssueRunOutcome | null = null;
  for (const event of events) {
    if (event.type === 'run.failed') {
      const outcome = runOutcome('failed', event.message, event.code);
      if (event.code === 'budget_exceeded') {
        budgetExhausted = { ...outcome, kind: 'budget-exhausted' };
      }
      failed = outcome;
      continue;
    }
    if (event.type === 'run.cancelled') {
      const code = codeOf(event);
      const outcome = runOutcome('cancelled', event.reason, code);
      if (code === 'budget_exceeded') {
        budgetExhausted = { ...outcome, kind: 'budget-exhausted' };
      }
      cancelled = outcome;
      continue;
    }
    if (event.type === 'run.completed' || event.type === 'done') {
      completed = runOutcome('completed', event.text);
    }
  }
  return budgetExhausted ?? failed ?? cancelled ?? completed;
}

export function issueRunStopReasonOf(outcome: IssueRunOutcome): string | null {
  return outcome.kind === 'cancelled' ? (outcome.message ?? null) : null;
}

function runOutcome(kind: IssueRunOutcomeKind, message?: string, code?: string): IssueRunOutcome {
  return {
    kind,
    ...(message === undefined ? {} : { message }),
    ...(code === undefined ? {} : { code }),
  };
}

function codeOf(event: SessionEvent): string | undefined {
  const code = (event as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}
