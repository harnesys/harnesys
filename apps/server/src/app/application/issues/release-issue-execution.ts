import type { RunLifecycleStore } from 'harnesys';
import type { IssueDomainEvent, IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import type { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import type { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import type { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { type IssueRunOutcome, issueRunStopReasonOf } from './issue-run-outcome.ts';

export interface ReleaseIssueExecutionDeps {
  orgId: string;
  issueExecutions?: IssueExecutionPort;
  journal?: IssueExecutionJournalPort;
  events?: IssueEventsPort;
  worktrees?: RepositoryWorktreePort;
  runs?: Pick<RunLifecycleStore, 'get'>;
}

export interface ReleaseIssueExecutionOptions {
  fromCancellation?: boolean;
}

export async function releaseIssueExecution(
  deps: ReleaseIssueExecutionDeps,
  runId: string,
  at: string,
  outcome: IssueRunOutcome,
  options: ReleaseIssueExecutionOptions = {},
): Promise<IssueExecution | null> {
  const settled = await settleJournal(deps.journal, deps.orgId, runId, at, outcome);
  const released = (await deps.issueExecutions?.releaseByRunId(deps.orgId, runId, at)) ?? null;
  await deps.worktrees?.clearActiveRun(deps.orgId, runId, at);
  if (released === null) {
    return null;
  }
  const journalRow =
    settled ?? (await settledRowOf(deps.journal, deps.orgId, released.issueId, runId));
  const startedAt = (await deps.runs?.get(runId))?.startedAt ?? released.createdAt;
  deps.events?.emit(
    deps.orgId,
    settledEventOf({
      released,
      runId,
      outcome,
      journalRow,
      startedAt,
      settledAt: at,
      fromCancellation: options.fromCancellation === true,
    }),
  );
  return released;
}

async function settleJournal(
  journal: IssueExecutionJournalPort | undefined,
  orgId: string,
  runId: string,
  at: string,
  outcome: IssueRunOutcome,
): Promise<IssueExecution | null> {
  if (journal === undefined) {
    return null;
  }
  return await journal.settleByRunId(orgId, runId, {
    outcome: outcome.kind,
    stopReason: issueRunStopReasonOf(outcome),
    settledAt: at,
  });
}

async function settledRowOf(
  journal: IssueExecutionJournalPort | undefined,
  orgId: string,
  issueId: string,
  runId: string,
): Promise<IssueExecution | null> {
  if (journal === undefined) {
    return null;
  }
  const rows = await journal.listByIssue(orgId, issueId);
  return rows.find((row) => row.runId === runId && row.outcome !== null) ?? null;
}

function settledEventOf(input: {
  released: IssueExecution;
  runId: string;
  outcome: IssueRunOutcome;
  journalRow: IssueExecution | null;
  startedAt: string;
  settledAt: string;
  fromCancellation: boolean;
}): IssueDomainEvent {
  const outcome = input.journalRow?.outcome ?? input.outcome.kind;
  const stopReason =
    input.journalRow === null ? issueRunStopReasonOf(input.outcome) : input.journalRow.stopReason;
  const verdict =
    input.journalRow === null
      ? (input.released.verdict ?? null)
      : (input.journalRow.verdict ?? null);
  return {
    type: 'issue-execution-settled',
    issueId: input.released.issueId,
    runId: input.runId,
    agentId: input.released.agentId,
    outcome,
    ...(verdict === null ? {} : { verdict }),
    ...(stopReason === null ? {} : { stopReason }),
    ...(input.outcome.message === undefined ? {} : { message: input.outcome.message }),
    ...(input.outcome.code === undefined ? {} : { code: input.outcome.code }),
    ...(input.outcome.report === undefined ? {} : { report: input.outcome.report }),
    startedAt: input.startedAt,
    settledAt: input.settledAt,
    ...(input.fromCancellation ? { fromCancellation: true } : {}),
    ...(outcome === 'budget-exhausted'
      ? { budgetExhaustion: { message: input.outcome.message ?? 'budget exhausted' } }
      : {}),
  };
}
