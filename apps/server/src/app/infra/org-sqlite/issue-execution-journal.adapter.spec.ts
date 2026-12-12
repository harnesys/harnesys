import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BOARD_TEMPLATES } from '@harnesys/contracts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { IssueBoardRepositoryAdapter } from '../issues/board-repository.adapter.ts';
import { createTestLayout } from '../issues/board-repository.test-layout.ts';
import { IssueRepositoryAdapter } from '../issues/issue-repository.adapter.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { IssueExecutionAdapter } from './issue-execution.adapter.ts';
import { IssueExecutionJournalAdapter } from './issue-execution-journal.adapter.ts';

let orgSeq = 0;
let runSeq = 0;
let seqMoment = Date.parse('2026-01-01T00:00:00.000Z');

describe('IssueExecutionJournalAdapter (sqlite)', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-exec-journal-'));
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

  interface SettledRunSpec {
    issueId: string;
    agentId: string;
    status: string;
    ruleId?: string | null;
    outcome: 'completed' | 'failed' | 'cancelled' | 'budget-exhausted';
    stopReason?: string | null;
  }

  async function settleRun(spec: SettledRunSpec): Promise<string> {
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
    return runId;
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

  test('settleByRunId writes outcome once per runId and no-ops on re-settle', async () => {
    const issueId = crypto.randomUUID();
    runSeq += 1;
    seqMoment += 1000;
    const at = new Date(seqMoment).toISOString();
    const reserved = await executions.reserve({
      id: crypto.randomUUID(),
      orgId,
      issueId,
      agentId: 'agent-1',
      correlationId: `issue:${issueId}:doing:agent-1:${runSeq}`,
      requestedStatus: 'doing',
      ruleId: 'rule-1',
      createdAt: at,
      updatedAt: at,
    });
    const runId = 'run-settle-once';
    await executions.activate(orgId, reserved.id, runId, at);
    const first = await journal.settleByRunId(orgId, runId, {
      outcome: 'failed',
      stopReason: 'agent stopped',
      settledAt: at,
    });
    expect(first?.outcome).toBe('failed');
    const later = new Date(++seqMoment).toISOString();
    const second = await journal.settleByRunId(orgId, runId, {
      outcome: 'completed',
      stopReason: 'overwritten?',
      settledAt: later,
    });
    expect(second).toBeNull();
    const stored = (await journal.listByIssue(orgId, issueId)).find((row) => row.runId === runId);
    expect(stored?.outcome).toBe('failed');
    expect(stored?.stopReason).toBe('agent stopped');
    expect(stored?.settledAt).toBe(at);
    await executions.releaseByRunId(orgId, runId, later);
  });

  test('settleByRunId finds nothing without a run', async () => {
    const settled = await journal.settleByRunId(orgId, 'run-missing', {
      outcome: 'completed',
      stopReason: null,
      settledAt: new Date().toISOString(),
    });
    expect(settled).toBeNull();
  });

  test('listByIssue orders latest first, findLatestSettled returns settled with stopReason', async () => {
    const issueId = crypto.randomUUID();
    await settleRun({
      issueId,
      agentId: 'agent-1',
      status: 'doing',
      ruleId: 'rule-1',
      outcome: 'failed',
      stopReason: 'first',
    });
    await settleRun({
      issueId,
      agentId: 'agent-1',
      status: 'doing',
      ruleId: 'rule-1',
      outcome: 'cancelled',
      stopReason: 'issue closed',
    });
    const rows = await journal.listByIssue(orgId, issueId);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.outcome).toBe('cancelled');
    expect(rows[0]?.stopReason).toBe('issue closed');
    const latest = await journal.findLatestSettled(orgId, issueId);
    expect(latest?.outcome).toBe('cancelled');
    expect(latest?.settledAt).not.toBeNull();
  });

  test('attempts snapshot counts terminal runs only: cancelled counts, in-flight and reserve-only do not', async () => {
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
      agentId: 'agent-1',
      status: 'doing',
      ruleId: 'rule-1',
      outcome: 'cancelled',
      stopReason: 'loop cut',
    });
    await settleRun({
      issueId,
      agentId: 'agent-2',
      status: 'doing',
      ruleId: 'rule-2',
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
    const snapshot = await journal.getAttemptsSnapshot(orgId, issueId, 'doing', 'agent-1');
    expect(snapshot.status).toBe(3);
    expect(snapshot.assignee).toBe(2);
    expect(snapshot.byRule).toEqual({ 'rule-1': 2, 'rule-2': 2 });
    const noAssignee = await journal.getAttemptsSnapshot(orgId, issueId, 'doing', null);
    expect(noAssignee.assignee).toBe(0);
    const review = await journal.getAttemptsSnapshot(orgId, issueId, 'review', 'agent-1');
    expect(review.status).toBe(1);
    expect(review.assignee).toBe(1);
  });

  test('attempts.rule survives fireTrail cleanup: source is issue_executions', async () => {
    const boardId = crypto.randomUUID();
    const issueId = crypto.randomUUID();
    const boards = new IssueBoardRepositoryAdapter(provider, transactions);
    const issues = new IssueRepositoryAdapter(provider, transactions);
    const at = new Date(seqMoment).toISOString();
    await boards.insert({
      id: boardId,
      orgId,
      name: 'Board',
      description: '',
      color: '#000000',
      icon: 'box',
      status: 'active',
      archivedAt: null,
      createdAt: at,
      updatedAt: at,
      statuses: BOARD_TEMPLATES.simple.statuses.map((status) => ({ ...status })),
    });
    await issues.insert({
      id: issueId,
      orgId,
      boardId,
      title: 'Looping issue',
      description: '',
      statusKey: 'doing',
      priority: 3,
      type: 'task',
      createdByActorId: null,
      labels: [],
      parentIssueId: null,
      startDate: null,
      dueDate: null,
      closedAt: null,
      fireTrail: [
        {
          agentId: '44444444-4444-4444-8444-444444444444',
          statusKey: 'doing',
          ruleId: '55555555-5555-5555-8555-555555555555',
          reason: 'rule',
          outcome: 'fired',
          at,
        },
      ],
      sourceId: null,
      workspaceSubpath: null,
      branch: null,
      worktreeOnStatus: null,
      archivedAt: null,
      createdAt: at,
      updatedAt: at,
    });
    await settleRun({
      issueId,
      agentId: 'agent-1',
      status: 'doing',
      ruleId: 'rule-1',
      outcome: 'failed',
    });
    await settleRun({
      issueId,
      agentId: 'agent-1',
      status: 'doing',
      ruleId: 'rule-1',
      outcome: 'failed',
    });
    const before = await journal.getAttemptsSnapshot(orgId, issueId, 'doing', 'agent-1');
    expect(before.byRule).toEqual({ 'rule-1': 2 });
    await issues.update(orgId, issueId, {
      fireTrail: [],
      updatedAt: new Date(seqMoment).toISOString(),
    });
    const after = await journal.getAttemptsSnapshot(orgId, issueId, 'doing', 'agent-1');
    expect(after).toEqual(before);
  });
});
