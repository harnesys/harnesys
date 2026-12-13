import { declaresSettledTransitions } from '@harnesys/contracts';
import type { RunLifecycleStore } from 'harnesys';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueDomainEvent } from '../../domain/issue/issue-events.port.ts';
import type { RuleDirectorySnapshot } from '../../domain/issue/rule-targets.ts';
import type { IssueRunOutcome } from './issue-run-outcome.ts';

export type IssueExecutionSettledEvent = Extract<
  IssueDomainEvent,
  { type: 'issue-execution-settled' }
>;

type SettleNoticeKind = 'none' | 'uncovered' | 'settled';

export function settleNoticeKind(
  board: IssueBoardRecord,
  event: IssueExecutionSettledEvent,
  covered: boolean,
): SettleNoticeKind {
  if (declaresSettledTransitions(board.rules)) {
    return covered ? 'settled' : 'uncovered';
  }
  return event.outcome === 'completed' ? 'settled' : 'none';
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
