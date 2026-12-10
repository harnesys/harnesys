import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { record } from '../../application/issues/issue-reason.fakes.ts';
import { issueJournalFacts } from '../../application/issues/issue-reason.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { createTestLayout } from '../issues/board-repository.test-layout.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { IssueExecutionAdapter } from './issue-execution.adapter.ts';
import { IssueExecutionJournalAdapter } from './issue-execution-journal.adapter.ts';

let orgSeq = 0;
let runSeq = 0;
let seqMoment = Date.parse('2026-01-01T00:00:00.000Z');

describe('IssueExecutionJournalAdapter.listByIssues (sqlite)', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-exec-journal-batch-'));
  const layout = createTestLayout(home);
  const provider = new SqlitePersistenceProvider(layout);
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());
  bindOrgTransactions(transactions);
  const executions = new IssueExecutionAdapter(provider);
  const journal = new IssueExecutionJournalAdapter(provider);
  let orgId = '';

  afterAll(async () => {
    unbindOrgTransactions();
    rmSync(home, { recursive: true, force: true });
  });

  beforeEach(() => {
    orgSeq += 1;
    orgId = `33333333-3333-4333-8333-${String(orgSeq).padStart(12, '0')}`;
    layout.ensureOrgDir(orgId);
  });

  async function settleRun(spec: {
    issueId: string;
    agentId: string;
    status: string;
    ruleId?: string | null;
    outcome: 'completed' | 'failed' | 'cancelled' | 'budget-exhausted';
    stopReason?: string | null;
  }): Promise<void> {
    runSeq += 1;
    seqMoment += 1000;
    const at = new Date(seqMoment).toISOString();
    const reserved = await executions.reserve({
      id: crypto.randomUUID(),
      orgId,
      issueId: spec.issueId,
      agentId: spec.agentId,
      correlationId: `issue:${spec.issueId}:${spec.status}:${spec.agentId}:${runSeq}`,
      requestedStatus: spec.status,
      ruleId: spec.ruleId ?? null,
      createdAt: at,
      updatedAt: at,
    });
    const runId = `run-${runSeq}`;
    await executions.activate(orgId, reserved.id, runId, at);
    await journal.settleByRunId(orgId, runId, {
      outcome: spec.outcome,
      stopReason: spec.stopReason ?? null,
      settledAt: at,
    });
    await executions.releaseByRunId(orgId, runId, at);
  }

  async function reserveInFlight(issueId: string, agentId: string, status: string): Promise<void> {
    runSeq += 1;
    seqMoment += 1000;
    const at = new Date(seqMoment).toISOString();
    const reserved = await executions.reserve({
      id: crypto.randomUUID(),
      orgId,
      issueId,
      agentId,
      correlationId: `issue:${issueId}:${status}:${agentId}:${runSeq}`,
      requestedStatus: status,
      createdAt: at,
      updatedAt: at,
    });
    await executions.activate(orgId, reserved.id, `run-${runSeq}`, at);
  }

  async function reserveAndDrop(issueId: string, agentId: string, status: string): Promise<void> {
    runSeq += 1;
    seqMoment += 1000;
    const at = new Date(seqMoment).toISOString();
    const reserved = await executions.reserve({
      id: crypto.randomUUID(),
      orgId,
      issueId,
      agentId,
      correlationId: `issue:${issueId}:${status}:${agentId}:${runSeq}`,
      requestedStatus: status,
      createdAt: at,
      updatedAt: at,
    });
    await executions.release(orgId, reserved.id, at);
  }

  test('returns rows only for requested issues, latest first', async () => {
    const issueA = crypto.randomUUID();
    const issueC = crypto.randomUUID();
    await settleRun({
      issueId: issueA,
      agentId: 'agent-1',
      status: 'doing',
      ruleId: 'rule-1',
      outcome: 'failed',
      stopReason: 'first',
    });
    await settleRun({
      issueId: issueA,
      agentId: 'agent-1',
      status: 'doing',
      ruleId: 'rule-1',
      outcome: 'cancelled',
      stopReason: 'second',
    });
    await settleRun({
      issueId: issueC,
      agentId: 'agent-2',
      status: 'review',
      ruleId: 'rule-2',
      outcome: 'completed',
    });
    const rows = await journal.listByIssues(orgId, [issueA, issueC]);
    expect(rows).toHaveLength(3);
    expect(rows.every((row) => row.issueId === issueA || row.issueId === issueC)).toBe(true);
    const firstForA = rows.find((row) => row.issueId === issueA);
    expect(firstForA?.stopReason).toBe('second');
    expect(await journal.listByIssues(orgId, [])).toEqual([]);
  });

  test('in-memory derivation from the batched rows matches the per-issue reads', async () => {
    const issueId = crypto.randomUUID();
    await settleRun({
      issueId,
      agentId: 'agent-1',
      status: 'doing',
      ruleId: 'rule-1',
      outcome: 'failed',
    });
    await settleRun({
      issueId,
      agentId: 'agent-2',
      status: 'doing',
      ruleId: 'rule-1',
      outcome: 'completed',
    });
    await settleRun({
      issueId,
      agentId: 'agent-1',
      status: 'review',
      ruleId: 'rule-2',
      outcome: 'completed',
    });
    await reserveInFlight(issueId, 'agent-1', 'doing');
    await reserveAndDrop(issueId, 'agent-3', 'doing');
    const rows = await journal.listByIssues(orgId, [issueId]);
    const issue = record({ id: issueId, statusKey: 'doing', assigneeAgentId: 'agent-1' });
    const derived = issueJournalFacts(issue, rows);
    const [attempts, lastSettled] = await Promise.all([
      journal.getAttemptsSnapshot(orgId, issueId, 'doing', issue.assigneeAgentId),
      journal.findLatestSettled(orgId, issueId),
    ]);
    expect(derived.attempts).toEqual(attempts);
    expect(derived.lastSettled).toEqual(lastSettled);
    expect(derived.activeExecution).toEqual(await executions.findActiveByIssue(orgId, issueId));
  });
});
