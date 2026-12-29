import type { Logger } from '@harnesys/brix';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueDependencyRepositoryPort } from '../../domain/issue/issue-dependency-repository.port.ts';
import type { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import type { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { type ResolvedFire, resolveFire } from '../../domain/issue/resolve-fire.ts';
import type { RuleEvent } from '../../domain/issue/rule-engine.ts';
import {
  engineAttempts,
  engineRefs,
  hasOpenBlockersAsync,
  issueClosedChecker,
  toEngineIssue,
} from './issue-rule-support.ts';
import type { RuleDirectoryService } from './rule-directory.service.ts';

export type SettledStepEvent = Extract<RuleEvent, { type: 'script_settled' | 'workflow_settled' }>;

export interface ResolveSettledStepInput {
  orgId: string;
  kind: 'script' | 'workflow';
  issue: IssueRecord;
  run: { requestedStatus: string; matchedRuleId: string | null };
  event: SettledStepEvent;
  issues: IssueRepositoryPort;
  boards: IssueBoardRepositoryPort;
  dependencies: IssueDependencyRepositoryPort;
  labels: IssueLabelRepositoryPort;
  journal: IssueExecutionJournalPort;
  ruleDirectory: RuleDirectoryService;
  log: Logger;
}

export type ResolvedSettledStep =
  | { kind: 'stale' | 'none' }
  | {
      kind: 'matched';
      issue: IssueRecord;
      board: IssueBoardRecord;
      resolved: ResolvedFire;
    };

/**
 * Resolves the board rules for a settled script/workflow step.
 *
 * A settlement attempt can persist its status move and then fail before the
 * downstream actions finish (dispatch, wakes, notifications). The coordinator
 * retries such a run after a short delay, at which point the card already sits
 * in the rule's target column. With `matchedRuleId` recorded we resume that
 * settlement against the run's original requested column and only continue if
 * the recomputed rule still resolves to the card's current column; otherwise the
 * card really did leave mid-run and the run is stale.
 */
export async function resolveSettledStep(
  input: ResolveSettledStepInput,
): Promise<ResolvedSettledStep> {
  const { orgId, issue, run, event } = input;
  const board = await input.boards.findById(orgId, issue.boardId);
  if (!board) {
    return { kind: 'stale' };
  }
  const movedMidRun = issue.statusKey !== run.requestedStatus;
  if (movedMidRun && run.matchedRuleId === null) {
    logStale(input.log, input, 'card left the run column: no rule evaluated');
    return { kind: 'stale' };
  }
  const isClosed = issueClosedChecker({
    orgId,
    issues: input.issues,
    boards: input.boards,
  });
  const openBlockers = await hasOpenBlockersAsync(
    await input.dependencies.listAll(orgId),
    issue.id,
    isClosed,
  );
  const rulesIssue = movedMidRun ? { ...issue, statusKey: run.requestedStatus } : issue;
  const attempts = await engineAttempts({ journal: input.journal, orgId, issue: rulesIssue });
  const resolved = resolveFire({
    rules: board.rules,
    event,
    issue: toEngineIssue(rulesIssue, openBlockers, attempts),
    refs: await engineRefs({
      board,
      labels: input.labels,
      snapshot: await input.ruleDirectory.snapshot(orgId),
      orgId,
    }),
    explicitAssignee: null,
    hasOpenBlockers: openBlockers,
  });
  if (resolved.matchedRuleIds.length === 0) {
    if (movedMidRun) {
      logStale(input.log, input, 'resumed settlement matched no rule; card left the run column');
      return { kind: 'stale' };
    }
    return { kind: 'none' };
  }
  if (movedMidRun && resolved.finalStatusKey !== issue.statusKey) {
    logStale(input.log, input, 'card moved away before resumed settlement could finish', {
      resolvedStatusKey: resolved.finalStatusKey,
    });
    return { kind: 'stale' };
  }
  return { kind: 'matched', issue, board, resolved };
}

function logStale(
  log: Logger,
  input: ResolveSettledStepInput,
  message: string,
  extra: Record<string, unknown> = {},
): void {
  log.info(
    {
      orgId: input.orgId,
      issueId: input.issue.id,
      step: input.event.step,
      statusKey: input.issue.statusKey,
      requestedStatus: input.run.requestedStatus,
      ...extra,
    },
    `${input.kind}: ${message}`,
  );
}
