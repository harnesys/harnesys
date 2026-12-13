import { declaresSettledTransitions } from '@harnesys/contracts';
import type { RunLifecycleStore } from 'harnesys';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueDomainEvent } from '../../domain/issue/issue-events.port.ts';
import type { RuleDirectorySnapshot } from '../../domain/issue/rule-targets.ts';
import type { SettleCoverage } from '../../domain/issue/settle-coverage.ts';
import {
  deadRefOutcomeText,
  deadRefOutcomeTitle,
  notificationTitle,
  settledNoticeText,
  uncoveredOutcomeText,
  uncoveredOutcomeTitle,
} from './issue-run-notice-text.ts';
import type { IssueRunOutcome } from './issue-run-outcome.ts';

export type IssueExecutionSettledEvent = Extract<
  IssueDomainEvent,
  { type: 'issue-execution-settled' }
>;

export type SettleNoticeKind =
  | 'none'
  | 'uncovered'
  | 'dead-ref'
  | 'in-place'
  | 'blocked'
  | 'manual-silent'
  | 'manual-stalled';

export type SettleNoticeDeliveredKind = Exclude<SettleNoticeKind, 'none' | 'in-place'>;

export interface SettleNoticeContent {
  text: string;
  title: string;
}

export function settleNoticeKind(
  board: IssueBoardRecord,
  event: IssueExecutionSettledEvent,
  coverage: SettleCoverage,
): SettleNoticeKind {
  if (!declaresSettledTransitions(board.rules)) {
    return event.outcome === 'completed' ? 'manual-silent' : 'manual-stalled';
  }
  switch (coverage.kind) {
    case 'none':
      return 'uncovered';
    case 'dead-ref':
      return 'dead-ref';
    case 'in-place':
      return 'in-place';
    case 'moved':
      return 'blocked';
  }
}

export function settleNoticeContent(
  issue: IssueRecord,
  event: IssueExecutionSettledEvent,
  coverage: SettleCoverage,
  kind: SettleNoticeDeliveredKind,
): SettleNoticeContent {
  const outcome = outcomeOf(event);
  switch (kind) {
    case 'uncovered':
      return {
        text: uncoveredOutcomeText(outcome, issue.statusKey),
        title: uncoveredOutcomeTitle(issue.title, outcome, issue.statusKey),
      };
    case 'dead-ref':
      return {
        text: deadRefOutcomeText(outcome, issue.statusKey, coverage.missingStatusKeys),
        title: deadRefOutcomeTitle(issue.title, outcome, issue.statusKey),
      };
    case 'blocked':
    case 'manual-silent':
    case 'manual-stalled':
      return {
        text: settledNoticeText(outcome, kind),
        title: notificationTitle(issue.title, outcome),
      };
  }
}

export function assigneeActorIdOf(
  snapshot: RuleDirectorySnapshot,
  assigneeAgentId: string | null,
): string | null {
  if (assigneeAgentId === null) {
    return null;
  }
  return (
    snapshot.actors.find((actor) => actor.kind === 'agent' && actor.refId === assigneeAgentId)
      ?.id ?? null
  );
}

export function movedAfterSettle(issue: IssueRecord, event: IssueExecutionSettledEvent): boolean {
  const enteredMs = Date.parse(issue.statusEnteredAt ?? '');
  const settledMs = Date.parse(event.settledAt);
  return !Number.isNaN(enteredMs) && !Number.isNaN(settledMs) && enteredMs >= settledMs;
}

export function outcomeOf(event: IssueExecutionSettledEvent): IssueRunOutcome {
  return {
    kind: event.outcome,
    ...(event.message === undefined ? {} : { message: event.message }),
    ...(event.code === undefined ? {} : { code: event.code }),
    ...(event.report === undefined ? {} : { report: event.report }),
  };
}

export async function collectDescendants(
  lifecycle: RunLifecycleStore,
  parentRunId: string,
  runIds: Set<string>,
): Promise<void> {
  const children = await lifecycle.childrenByParent(parentRunId);
  for (const child of children) {
    if (runIds.has(child.runId)) {
      continue;
    }
    runIds.add(child.runId);
    await collectDescendants(lifecycle, child.runId, runIds);
  }
}
