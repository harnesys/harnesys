import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { createTestLayout } from '../issues/board-repository.test-layout.ts';
import { IssueWorkflowRunRepositoryAdapter } from '../issues/issue-workflow-run-repository.adapter.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { IssueExecutionAdapter } from './issue-execution.adapter.ts';
import { IssueExecutionJournalAdapter } from './issue-execution-journal.adapter.ts';

let orgSeq = 0;
let runSeq = 0;
let seqMoment = Date.parse('2026-01-01T00:00:00.000Z');

describe('IssueExecutionJournalAdapter workflow attempts (sqlite)', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-workflow-attempts-'));
  const layout = createTestLayout(home);
  const provider = new SqlitePersistenceProvider(layout);
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());
  bindOrgTransactions(transactions);
  const executions = new IssueExecutionAdapter(provider);
  const journal = new IssueExecutionJournalAdapter(provider);
  const workflowRuns = new IssueWorkflowRunRepositoryAdapter(provider);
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

  async function settleAgentRun(spec: {
    issueId: string;
    agentId: string;
    status: string;
    ruleId?: string | null;
    outcome: 'completed' | 'failed' | 'cancelled' | 'budget-exhausted';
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
      stopReason: null,
      settledAt: at,
    });
    await executions.releaseByRunId(orgId, runId, at);
  }

  async function addWorkflowRun(spec: {
    issueId: string;
    status: string;
    ruleId?: string | null;
    phase?: 'gate' | 'effect';
    outcome?: 'completed' | 'failed' | 'cancelled' | 'timeout' | null;
  }): Promise<void> {
    runSeq += 1;
    seqMoment += 1000;
    const at = new Date(seqMoment).toISOString();
    const id = crypto.randomUUID();
    const step = `step-${runSeq}`;
    await workflowRuns.insert({
      id,
      orgId,
      boardId: crypto.randomUUID(),
      issueId: spec.issueId,
      ruleId: spec.ruleId ?? null,
      step,
      phase: spec.phase ?? 'gate',
      workflowId: crypto.randomUUID(),
      workflowVersionId: crypto.randomUUID(),
      workflowVersion: 1,
      workflowName: 'Workflow',
      runId: `wf-run-${runSeq}`,
      requestedStatus: spec.status,
      idempotencyKey: `${step}:${runSeq}`,
      createdAt: at,
      updatedAt: at,
    });
    if (spec.outcome !== null && spec.outcome !== undefined) {
      await workflowRuns.settle(orgId, id, {
        outcome: spec.outcome,
        verdict: null,
        result: null,
        error: null,
        settledAt: at,
        updatedAt: at,
      });
    }
  }

  test('attempts snapshot counts terminal workflow step runs alongside agent executions', async () => {
    const issueId = crypto.randomUUID();
    await settleAgentRun({
      issueId,
      agentId: 'agent-1',
      status: 'doing',
      ruleId: 'rule-1',
      outcome: 'failed',
    });
    await addWorkflowRun({ issueId, status: 'doing', ruleId: 'rule-1', outcome: 'completed' });
    await addWorkflowRun({ issueId, status: 'doing', ruleId: 'rule-1', outcome: 'timeout' });
    await addWorkflowRun({ issueId, status: 'doing', ruleId: null, outcome: 'cancelled' });
    await addWorkflowRun({
      issueId,
      status: 'doing',
      ruleId: 'rule-2',
      phase: 'effect',
      outcome: 'failed',
    });
    await addWorkflowRun({ issueId, status: 'review', ruleId: 'rule-1', outcome: 'completed' });
    await addWorkflowRun({ issueId, status: 'doing', ruleId: 'rule-1', outcome: null });
    const snapshot = await journal.getAttemptsSnapshot(orgId, issueId, 'doing', 'agent-1');
    expect(snapshot.status).toBe(4);
    expect(snapshot.assignee).toBe(1);
    expect(snapshot.byRule).toEqual({ 'rule-1': 4, 'rule-2': 1 });
    const review = await journal.getAttemptsSnapshot(orgId, issueId, 'review', 'agent-1');
    expect(review.status).toBe(1);
    expect(review.assignee).toBe(0);
    expect(review.byRule).toEqual({ 'rule-1': 4, 'rule-2': 1 });
  });

  test('manual card workflow runs (no rule) do not consume attempts', async () => {
    const issueId = crypto.randomUUID();
    await addWorkflowRun({ issueId, status: 'doing', ruleId: null, outcome: 'completed' });
    const snapshot = await journal.getAttemptsSnapshot(orgId, issueId, 'doing', 'agent-1');
    expect(snapshot).toEqual({ status: 0, assignee: 0, byRule: {} });
  });

  test('workflow-only issue attempts count terminal runs and exclude in-flight', async () => {
    const issueId = crypto.randomUUID();
    await addWorkflowRun({ issueId, status: 'doing', ruleId: 'rule-1', outcome: 'failed' });
    await addWorkflowRun({ issueId, status: 'doing', ruleId: 'rule-1', outcome: null });
    const snapshot = await journal.getAttemptsSnapshot(orgId, issueId, 'doing', 'agent-1');
    expect(snapshot).toEqual({ status: 1, assignee: 0, byRule: { 'rule-1': 1 } });
  });
});
