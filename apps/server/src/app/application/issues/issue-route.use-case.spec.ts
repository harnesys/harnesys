import { describe, expect, test } from 'bun:test';
import type { IssueInsert, IssuePatch, IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueRunOutcomeKind } from '../../domain/issue/issue-events.port.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import type {
  IssueAttemptsSnapshot,
  IssueBoardStatusAttemptsRow,
} from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { UsageRunCost } from '../../domain/usage/usage-port.ts';
import { UsagePort } from '../../domain/usage/usage-port.ts';
import { issueRecord } from './dispatch-issue-execution.fakes.ts';
import { IssueRouteUseCase } from './issue-route.use-case.ts';

class FakeIssues extends IssueRepositoryPort {
  constructor(private readonly rows: IssueRecord[]) {
    super();
  }

  async listByOrg(): Promise<IssueRecord[]> {
    return this.rows;
  }

  listByBoardWindow(): Promise<never> {
    throw new Error('not used');
  }

  async findById(orgId: string, id: string): Promise<IssueRecord | undefined> {
    return this.rows.find((row) => row.orgId === orgId && row.id === id);
  }

  findByBoardAndClientKey(): Promise<IssueRecord | undefined> {
    throw new Error('not used');
  }

  listChildren(): Promise<IssueRecord[]> {
    throw new Error('not used');
  }

  insert(_rec: IssueInsert): Promise<IssueRecord> {
    throw new Error('not used');
  }

  update(_orgId: string, _id: string, _patch: IssuePatch): Promise<IssueRecord> {
    throw new Error('not used');
  }

  delete(): Promise<void> {
    throw new Error('not used');
  }

  clearLabelFromAll(): Promise<void> {
    throw new Error('not used');
  }
}

class FakeJournal extends IssueExecutionJournalPort {
  constructor(private readonly rows: IssueExecution[]) {
    super();
  }

  settleByRunId(): Promise<IssueExecution | null> {
    throw new Error('not used');
  }

  async listByIssue(orgId: string, issueId: string): Promise<IssueExecution[]> {
    return this.rows.filter((row) => row.orgId === orgId && row.issueId === issueId);
  }

  listByIssues(): Promise<IssueExecution[]> {
    throw new Error('not used');
  }

  findLatestSettled(): Promise<IssueExecution | null> {
    throw new Error('not used');
  }

  getAttemptsSnapshot(): Promise<IssueAttemptsSnapshot> {
    throw new Error('not used');
  }

  listBoardStatusAttempts(): Promise<IssueBoardStatusAttemptsRow[]> {
    throw new Error('not used');
  }
}

class CountingUsage extends UsagePort {
  calls = 0;
  requestedRunIds: string[][] = [];

  async runCostsByRunIds(_orgId: string, runIds: string[]): Promise<UsageRunCost[]> {
    this.calls += 1;
    this.requestedRunIds.push([...runIds]);
    return runIds.map((runId) => ({ runId, costUsd: 1.5 }));
  }

  report(): never {
    throw new Error('not used');
  }

  summary(): never {
    throw new Error('not used');
  }

  record(): never {
    throw new Error('not used');
  }

  sumRunTokens(): Promise<number> {
    throw new Error('not used');
  }

  sumCostUsdByRunIds(): Promise<number> {
    throw new Error('not used');
  }

  sumAgentDayCostUsd(): Promise<number> {
    throw new Error('not used');
  }

  runsReport(): never {
    throw new Error('not used');
  }

  issuesReport(): never {
    throw new Error('not used');
  }

  reprice(): never {
    throw new Error('not used');
  }

  getPriceOverride(): Promise<never> {
    throw new Error('not used');
  }

  listPriceOverrides(): Promise<never[]> {
    throw new Error('not used');
  }

  setPriceOverride(): Promise<void> {
    throw new Error('not used');
  }

  deletePriceOverride(): Promise<boolean> {
    throw new Error('not used');
  }

  markBudgetMark(): Promise<boolean> {
    throw new Error('not used');
  }
}

const orgId = 'org-route';
const issueId = 'issue-route-1';

const issue = (): IssueRecord => issueRecord({ id: issueId, orgId });

const execution = (overrides: {
  id: string;
  createdAt: string;
  runId?: string | null;
  requestedStatus?: string;
  ruleId?: string | null;
  outcome?: IssueRunOutcomeKind | null;
  stopReason?: string | null;
  settledAt?: string | null;
}): IssueExecution => ({
  id: overrides.id,
  orgId,
  issueId,
  runId: overrides.runId === undefined ? `run-${overrides.id}` : overrides.runId,
  agentId: 'agent-1',
  worktreeId: null,
  correlationId: `issue:${issueId}:${overrides.requestedStatus ?? 'todo'}:agent-1`,
  leaseEpoch: 1,
  profileId: null,
  state: 'released',
  requestedStatus: overrides.requestedStatus ?? 'todo',
  ruleId: overrides.ruleId ?? null,
  outcome: overrides.outcome ?? null,
  stopReason: overrides.stopReason ?? null,
  settledAt: overrides.settledAt ?? null,
  createdAt: overrides.createdAt,
  updatedAt: overrides.createdAt,
});

function buildUseCase(executions: IssueExecution[], issues: IssueRecord[] = [issue()]) {
  const usage = new CountingUsage();
  const useCase = new IssueRouteUseCase(new FakeIssues(issues), new FakeJournal(executions), usage);
  return { useCase, usage };
}

describe('IssueRouteUseCase', () => {
  test('orders entries by enteredAt ascending and maps journal fields', async () => {
    const { useCase, usage } = buildUseCase([
      execution({ id: 'e2', createdAt: '2026-12-02T10:00:00.000Z', requestedStatus: 'doing' }),
      execution({ id: 'e1', createdAt: '2026-12-01T10:00:00.000Z', requestedStatus: 'todo' }),
    ]);
    const result = await useCase.execute({ orgId, issueId, includeCost: true });
    expect(result.issueId).toBe(issueId);
    expect(result.entries.map((entry) => entry.statusKey)).toEqual(['todo', 'doing']);
    expect(result.entries.map((entry) => entry.enteredAt)).toEqual([
      '2026-12-01T10:00:00.000Z',
      '2026-12-02T10:00:00.000Z',
    ]);
    expect(result.entries[0]).toMatchObject({ runId: 'run-e1', agentId: 'agent-1' });
    expect(usage.calls).toBe(1);
    expect(usage.requestedRunIds[0]).toEqual(['run-e1', 'run-e2']);
  });

  test('excludes reserve-only executions without a runId', async () => {
    const { useCase, usage } = buildUseCase([
      execution({ id: 'e1', createdAt: '2026-12-01T10:00:00.000Z', runId: null }),
      execution({ id: 'e2', createdAt: '2026-12-01T11:00:00.000Z' }),
    ]);
    const result = await useCase.execute({ orgId, issueId, includeCost: true });
    expect(result.entries.map((entry) => entry.runId)).toEqual(['run-e2']);
    expect(result.totals.runs).toBe(1);
    expect(usage.calls).toBe(1);
    expect(usage.requestedRunIds[0]).toEqual(['run-e2']);
  });

  test('joins costs from one batched call and sums totals', async () => {
    const { useCase, usage } = buildUseCase([
      execution({
        id: 'e1',
        createdAt: '2026-12-01T10:00:00.000Z',
        requestedStatus: 'todo',
        outcome: 'completed',
        stopReason: 'moved',
        settledAt: '2026-12-01T10:05:00.000Z',
        ruleId: 'rule-1',
      }),
      execution({ id: 'e2', createdAt: '2026-12-02T10:00:00.000Z', requestedStatus: 'doing' }),
    ]);
    const result = await useCase.execute({ orgId, issueId, includeCost: true });
    expect(usage.calls).toBe(1);
    expect(result.entries[0]).toMatchObject({
      ruleId: 'rule-1',
      outcome: 'completed',
      stopReason: 'moved',
      settledAt: '2026-12-01T10:05:00.000Z',
      costUsd: 1.5,
    });
    expect(result.totals).toEqual({ runs: 2, costUsd: 3 });
  });

  test('hides cost fields for non-privileged callers without fetching costs', async () => {
    const { useCase, usage } = buildUseCase([
      execution({ id: 'e1', createdAt: '2026-12-01T10:00:00.000Z' }),
    ]);
    const result = await useCase.execute({ orgId, issueId, includeCost: false });
    expect(result.entries[0]?.costUsd).toBeNull();
    expect(result.totals.costUsd).toBeNull();
    expect(result.totals.runs).toBe(1);
    expect(usage.calls).toBe(0);
  });

  test('returns an honest empty route for a card with no runs', async () => {
    const { useCase, usage } = buildUseCase([]);
    const result = await useCase.execute({ orgId, issueId, includeCost: true });
    expect(result).toEqual({
      issueId,
      entries: [],
      totals: { runs: 0, costUsd: 0 },
    });
    expect(usage.calls).toBe(0);
  });

  test('throws for a missing issue instead of returning an empty route', async () => {
    const { useCase } = buildUseCase([], []);
    await expect(useCase.execute({ orgId, issueId, includeCost: true })).rejects.toThrow(issueId);
  });
});
