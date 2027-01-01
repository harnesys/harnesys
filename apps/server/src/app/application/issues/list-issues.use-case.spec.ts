import { describe, expect, test } from 'bun:test';
import type { IssueInactiveReason, IssueReason } from '@harnesys/contracts';
import type { BoardRuleRecord, BoardStatusRecord } from '../../domain/issue/board.ts';
import type { IssueDependencyRecord, IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import { ISSUE_EXECUTION_ACTIVE_STATES } from '../../domain/issue/issue-execution.ts';
import { MemoryIssueExecutionJournal } from './dispatch-issue-journal.fakes.ts';
import { toIssuePublic } from './issue-mappers.ts';
import {
  ANCHOR,
  board,
  boardStatusWithMaxRuns,
  dependency,
  deps,
  directorySnapshot,
  execution,
  record,
  rule,
  STATUS_IN_PROGRESS,
} from './issue-reason.fakes.ts';
import { buildIssueReason } from './issue-reason.ts';
import { ListIssuesUseCase } from './list-issues.use-case.ts';

const OPEN_BLOCKER_ID = 'issue-blocker-open';

class CountingJournal extends MemoryIssueExecutionJournal {
  readonly calls: string[][] = [];

  constructor(rows: IssueExecution[]) {
    super(rows);
  }

  override async listByIssues(
    orgId: string,
    issueIds: readonly string[],
  ): Promise<IssueExecution[]> {
    this.calls.push([...issueIds]);
    return await super.listByIssues(orgId, issueIds);
  }
}

interface CardSpec {
  issue: IssueRecord;
  boardId: string;
  statuses: BoardStatusRecord[];
  rules: BoardRuleRecord[];
  rows: IssueExecution[];
  dependencies: IssueDependencyRecord[];
  code: IssueInactiveReason;
  archivedBoard?: boolean;
}

function cardSpec(parts: {
  id: string;
  code: IssueInactiveReason;
  issue?: Partial<IssueRecord>;
  statuses?: BoardStatusRecord[];
  rules?: BoardRuleRecord[];
  rows?: IssueExecution[];
  dependencies?: IssueDependencyRecord[];
  archivedBoard?: boolean;
}): CardSpec {
  return {
    issue: record({ id: parts.id, boardId: `board-${parts.id}`, ...parts.issue }),
    boardId: `board-${parts.id}`,
    statuses: parts.statuses ?? board().statuses,
    rules: parts.rules ?? [],
    rows: parts.rows ?? [],
    dependencies: parts.dependencies ?? [],
    code: parts.code,
    ...(parts.archivedBoard === true ? { archivedBoard: true } : {}),
  };
}

function harness(cards: CardSpec[]): {
  useCase: ListIssuesUseCase;
  journal: CountingJournal;
  directoryCalls: () => number;
} {
  const issues = cards.map((item) => item.issue);
  const dependencyRows = cards.flatMap((item) => item.dependencies);
  const boards = cards.map((item) =>
    board({
      id: item.boardId,
      statuses: item.statuses,
      rules: item.rules,
      ...(item.archivedBoard === true ? { status: 'archived', archivedAt: ANCHOR } : {}),
    }),
  );
  if (dependencyRows.length > 0) {
    issues.push(record({ id: OPEN_BLOCKER_ID, boardId: 'board-blocked' }));
    boards.push(board({ id: 'board-blocked' }));
  }
  const rows = cards.flatMap((item) => item.rows);
  const journal = new CountingJournal(rows);
  let directoryReads = 0;
  const publics = {
    many: async (_orgId: string, pageIssues: readonly IssueRecord[]) =>
      await Promise.all(
        pageIssues.map((issue) =>
          toIssuePublic(issue, {
            worktrees: { findActiveByBranch: async () => null } as never,
            hostId: 'host-1',
            dispatch: async () => ({ kind: 'none' }),
          }),
        ),
      ),
  };
  const useCase = new ListIssuesUseCase(
    { listByOrg: async () => issues } as never,
    { countsByIssue: async () => [] } as never,
    { countsByIssue: async () => [] } as never,
    {
      listByOrg: async (_orgId: string, options?: { includeArchived?: boolean }) =>
        options?.includeArchived === true
          ? boards
          : boards.filter((item) => item.status !== 'archived'),
    } as never,
    publics as never,
    { findById: async () => null } as never,
    journal,
    { listAll: async () => dependencyRows } as never,
    { findById: async () => undefined } as never,
    {
      snapshot: async () => {
        directoryReads += 1;
        return directorySnapshot();
      },
    } as never,
  );
  return { useCase, journal, directoryCalls: () => directoryReads };
}

async function expectedReason(
  card: CardSpec,
  allRows: IssueExecution[],
  dependencyRows: IssueDependencyRecord[],
): Promise<IssueReason | null> {
  const journal = new MemoryIssueExecutionJournal(allRows);
  const [attempts, lastSettled] = await Promise.all([
    journal.getAttemptsSnapshot(
      'org-1',
      card.issue.id,
      card.issue.statusKey,
      card.issue.assigneeAgentId,
    ),
    journal.findLatestSettled('org-1', card.issue.id),
  ]);
  return await buildIssueReason(deps(journal), {
    orgId: 'org-1',
    issue: card.issue,
    board: board({
      id: card.boardId,
      statuses: card.statuses,
      rules: card.rules,
    }),
    activeExecution:
      allRows
        .filter((row) => row.issueId === card.issue.id)
        .find((row) => ISSUE_EXECUTION_ACTIVE_STATES.includes(row.state)) ?? null,
    attempts,
    dependencies: dependencyRows.filter((row) => row.issueId === card.issue.id),
    lastSettled,
    isDependencyClosed: async (issueId: string) => issueId !== OPEN_BLOCKER_ID,
  });
}

function guardRule(check: { type: 'has_source' } | { type: 'has_label'; labelId: string }) {
  return rule({
    trigger: { type: 'status_entered', statusKey: STATUS_IN_PROGRESS },
    guards: [{ check, onFail: 'block' }],
  });
}

describe('ListIssuesUseCase reasons', () => {
  test('per-card reason matches the per-issue issue_get path with one directory and one journal read', async () => {
    const active = execution({
      issueId: 'issue-running',
      state: 'active',
      runId: 'run-r',
      outcome: null,
      settledAt: null,
    });
    const capFirst = execution({ issueId: 'issue-cap', runId: 'run-c1', outcome: 'failed' });
    const capSecond = execution({
      issueId: 'issue-cap',
      id: 'exec-c2',
      runId: 'run-c2',
      outcome: 'cancelled',
      stopReason: 'loop cut',
    });
    const completed = execution({ issueId: 'issue-settled', runId: 'run-t' });
    const cards: CardSpec[] = [
      cardSpec({ id: 'issue-archived', code: 'done', issue: { archivedAt: ANCHOR } }),
      cardSpec({ id: 'issue-running', code: 'running', rows: [active] }),
      cardSpec({ id: 'issue-backlog', code: 'status-not-started', issue: { statusKey: 'triage' } }),
      cardSpec({
        id: 'issue-cap',
        code: 'cap-reached',
        statuses: boardStatusWithMaxRuns(2),
        rows: [capSecond, capFirst],
      }),
      cardSpec({
        id: 'issue-blocked',
        code: 'waiting-blockers',
        rules: [guardRule({ type: 'has_label', labelId: 'label-1' })],
        dependencies: [dependency({ issueId: 'issue-blocked', dependsOnIssueId: OPEN_BLOCKER_ID })],
      }),
      cardSpec({
        id: 'issue-guard',
        code: 'blocked-by-guard',
        rules: [guardRule({ type: 'has_source' })],
      }),
      cardSpec({ id: 'issue-settled', code: 'completed-awaiting-transition', rows: [completed] }),
      cardSpec({ id: 'issue-idle', code: 'no-rule-matched' }),
    ];
    const { useCase, journal, directoryCalls } = harness(cards);

    const bounded = await useCase.execute({ orgId: 'org-1' });
    expect(journal.calls).toHaveLength(1);
    expect(directoryCalls()).toBe(1);
    const boundedIds = [...(journal.calls[0] ?? [])].sort();
    expect(boundedIds).not.toContain('issue-archived');
    expect(boundedIds).toEqual(
      [
        ...cards.filter((item) => item.issue.id !== 'issue-archived').map((item) => item.issue.id),
        OPEN_BLOCKER_ID,
      ].sort(),
    );
    expect(bounded.items.some((item) => item.id === 'issue-archived')).toBe(false);

    const full = await useCase.execute({ orgId: 'org-1', includeArchived: true });
    expect(journal.calls).toHaveLength(2);
    expect(directoryCalls()).toBe(2);
    expect(full.items).toHaveLength(cards.length + 1);
    const allRows = cards.flatMap((entry) => entry.rows);
    const allDependencies = cards.flatMap((entry) => entry.dependencies);
    for (const item of cards) {
      const row = full.items.find((entry) => entry.id === item.issue.id);
      const reason = await expectedReason(item, allRows, allDependencies);
      expect(row?.reason ?? null).toEqual(reason);
      expect(row?.reason?.code).toEqual(item.code);
    }
  });

  test('empty page reads nothing from the journal or directory', async () => {
    const { useCase, journal, directoryCalls } = harness([]);
    const response = await useCase.execute({ orgId: 'org-1' });
    expect(response.items).toEqual([]);
    expect(journal.calls).toHaveLength(0);
    expect(directoryCalls()).toBe(0);
  });
  test('includeArchived validates and lists cards on an archived board', async () => {
    const cards = [
      cardSpec({
        id: 'arch',
        code: 'done',
        issue: { archivedAt: ANCHOR },
        archivedBoard: true,
      }),
    ];
    const { useCase } = harness(cards);
    const res = await useCase.execute({
      orgId: 'org-1',
      boardId: 'board-arch',
      includeArchived: true,
    });
    expect(res.items.map((item) => item.id)).toEqual(['arch']);
  });
});
