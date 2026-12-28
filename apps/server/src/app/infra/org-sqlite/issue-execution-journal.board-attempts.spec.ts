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
import { IssueWorkflowRunRepositoryAdapter } from '../issues/issue-workflow-run-repository.adapter.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { IssueExecutionAdapter } from './issue-execution.adapter.ts';
import { IssueExecutionJournalAdapter } from './issue-execution-journal.adapter.ts';

let orgSeq = 0;
let runSeq = 0;
let seqMoment = Date.parse('2026-01-01T00:00:00.000Z');

describe('IssueExecutionJournalAdapter board status attempts (sqlite)', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-board-attempts-'));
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

  interface SettledRunSpec {
    issueId: string;
    agentId: string;
    status: string;
    outcome: 'completed' | 'failed' | 'cancelled' | 'budget-exhausted';
  }

  async function settleRun(spec: SettledRunSpec): Promise<void> {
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

  async function addWorkflowRun(
    issueId: string,
    status: string,
    outcome: 'completed' | 'failed' | 'cancelled' | 'timeout' | null,
    ruleId: string | null = 'rule-wf',
  ): Promise<void> {
    runSeq += 1;
    seqMoment += 1000;
    const at = new Date(seqMoment).toISOString();
    const id = crypto.randomUUID();
    const step = `step-${runSeq}`;
    await workflowRuns.insert({
      id,
      orgId,
      boardId: crypto.randomUUID(),
      issueId,
      ruleId,
      step,
      phase: 'gate',
      workflowId: crypto.randomUUID(),
      workflowVersionId: crypto.randomUUID(),
      workflowVersion: 1,
      workflowName: 'Workflow',
      runId: `wf-run-${runSeq}`,
      requestedStatus: status,
      idempotencyKey: `${step}:${runSeq}`,
      createdAt: at,
      updatedAt: at,
    });
    if (outcome !== null) {
      await workflowRuns.settle(orgId, id, {
        outcome,
        verdict: null,
        result: null,
        error: null,
        settledAt: at,
        updatedAt: at,
      });
    }
  }

  test('listBoardStatusAttempts sums terminal runs of non-archived cards per board status in one grouped pass', async () => {
    const boards = new IssueBoardRepositoryAdapter(provider, transactions);
    const issues = new IssueRepositoryAdapter(provider, transactions);
    const at = new Date(seqMoment).toISOString();
    async function seedBoard(): Promise<string> {
      const id = crypto.randomUUID();
      await boards.insert({
        id,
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
      return id;
    }
    async function seedIssue(
      boardId: string,
      statusKey: string,
      archived = false,
    ): Promise<string> {
      const id = crypto.randomUUID();
      await issues.insert({
        id,
        orgId,
        boardId,
        title: 'Issue',
        description: '',
        statusKey,
        priority: 3,
        type: 'task',
        createdByActorId: null,
        labels: [],
        parentIssueId: null,
        startDate: null,
        dueDate: null,
        closedAt: null,
        fireTrail: [],
        sourceId: null,
        workspaceSubpath: null,
        branch: null,
        worktreeOnStatus: null,
        archivedAt: archived ? at : null,
        createdAt: at,
        updatedAt: at,
      });
      return id;
    }
    const boardA = await seedBoard();
    const boardB = await seedBoard();
    const doingA = await seedIssue(boardA, 'doing');
    const doneA = await seedIssue(boardA, 'done');
    const archivedA = await seedIssue(boardA, 'doing', true);
    const doingB = await seedIssue(boardB, 'doing');
    await settleRun({ issueId: doingA, agentId: 'agent-1', status: 'doing', outcome: 'failed' });
    await settleRun({
      issueId: doingA,
      agentId: 'agent-1',
      status: 'doing',
      outcome: 'cancelled',
    });
    await settleRun({ issueId: doingA, agentId: 'agent-1', status: 'doing', outcome: 'completed' });
    await settleRun({ issueId: doneA, agentId: 'agent-1', status: 'done', outcome: 'completed' });
    await reserveInFlight(doingA, 'agent-1', 'doing');
    await settleRun({ issueId: archivedA, agentId: 'agent-1', status: 'doing', outcome: 'failed' });
    await settleRun({ issueId: doingB, agentId: 'agent-1', status: 'doing', outcome: 'failed' });
    await addWorkflowRun(doingA, 'doing', 'completed');
    await addWorkflowRun(doingA, 'doing', 'timeout');
    await addWorkflowRun(doingA, 'doing', 'completed', null);
    await addWorkflowRun(doingA, 'doing', null);
    await addWorkflowRun(doingA, 'done', 'failed');
    await addWorkflowRun(doneA, 'done', 'completed');
    await addWorkflowRun(archivedA, 'doing', 'failed');
    await addWorkflowRun(doingB, 'doing', 'failed');
    const rows = await journal.listBoardStatusAttempts(orgId);
    const boardARows = rows.filter((row) => row.boardId === boardA);
    expect(boardARows).toEqual([
      { boardId: boardA, statusKey: 'doing', attempts: 5 },
      { boardId: boardA, statusKey: 'done', attempts: 2 },
    ]);
    expect(rows.find((row) => row.boardId === boardB)).toEqual({
      boardId: boardB,
      statusKey: 'doing',
      attempts: 2,
    });
  });
});
