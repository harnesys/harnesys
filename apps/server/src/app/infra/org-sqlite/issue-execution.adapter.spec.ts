import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

describe('IssueExecutionAdapter (sqlite)', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-exec-verdict-'));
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
    orgId = `44444444-4444-4444-8444-${String(orgSeq).padStart(12, '0')}`;
    layout.ensureOrgDir(orgId);
  });

  async function activeRun(): Promise<{ id: string; runId: string; at: string }> {
    runSeq += 1;
    seqMoment += 1000;
    const at = new Date(seqMoment).toISOString();
    const issueId = crypto.randomUUID();
    const reserved = await executions.reserve({
      id: crypto.randomUUID(),
      orgId,
      issueId,
      agentId: 'agent-1',
      correlationId: `issue:${issueId}:review:agent-1:${runSeq}`,
      requestedStatus: 'review',
      createdAt: at,
      updatedAt: at,
    });
    const runId = `run-verdict-${runSeq}`;
    await executions.activate(orgId, reserved.id, runId, at);
    return { id: reserved.id, runId, at };
  }

  async function activeRowsFor(
    issueId: string,
  ): Promise<Array<{ id: string; state: string; agent_id: string }>> {
    const { kysely } = await provider.openOrg(orgId);
    return await kysely
      .selectFrom('issue_executions')
      .select(['id', 'state', 'agent_id'])
      .where('org_id', '=', orgId)
      .where('issue_id', '=', issueId)
      .where('state', 'in', ['reserved', 'active', 'handoff'])
      .execute();
  }

  test('fresh org gets both active execution unique indexes through migrations', async () => {
    const session = await provider.openOrg(orgId);
    const indexes = session.sqlite.query(`PRAGMA index_list('issue_executions')`).all() as Array<{
      name: string;
      unique: number;
      partial: number;
    }>;

    expect(indexes).toContainEqual(
      expect.objectContaining({
        name: 'issue_executions_active_issue_unique',
        unique: 1,
        partial: 1,
      }),
    );
    expect(indexes).toContainEqual(
      expect.objectContaining({
        name: 'issue_executions_org_correlation_unique',
        unique: 1,
        partial: 1,
      }),
    );
  });

  test('reserve returns the existing active execution for the same issue', async () => {
    seqMoment += 1000;
    const at = new Date(seqMoment).toISOString();
    const issueId = crypto.randomUUID();
    const first = await executions.reserve({
      id: crypto.randomUUID(),
      orgId,
      issueId,
      agentId: 'agent-1',
      correlationId: `issue:${issueId}:review:agent-1:first`,
      requestedStatus: 'review',
      createdAt: at,
      updatedAt: at,
    });

    seqMoment += 1000;
    const later = new Date(seqMoment).toISOString();
    const second = await executions.reserve({
      id: crypto.randomUUID(),
      orgId,
      issueId,
      agentId: 'agent-2',
      correlationId: `issue:${issueId}:review:agent-2:second`,
      requestedStatus: 'in_progress',
      createdAt: later,
      updatedAt: later,
    });

    expect(second.id).toBe(first.id);
    expect(second.agentId).toBe('agent-1');
    expect(second.correlationId).toBe(first.correlationId);
    expect(second.requestedStatus).toBe('review');
    expect(await activeRowsFor(issueId)).toEqual([
      { id: first.id, state: 'reserved', agent_id: 'agent-1' },
    ]);

    await executions.release(orgId, first.id, later);
    expect(await executions.findActiveByIssue(orgId, issueId)).toBeNull();
    expect(await activeRowsFor(issueId)).toEqual([]);

    const third = await executions.reserve({
      id: crypto.randomUUID(),
      orgId,
      issueId,
      agentId: 'agent-3',
      correlationId: `issue:${issueId}:review:agent-3:third`,
      requestedStatus: 'review',
      createdAt: later,
      updatedAt: later,
    });
    expect(third.id).not.toBe(first.id);
    expect(third.agentId).toBe('agent-3');
    expect(await activeRowsFor(issueId)).toEqual([
      { id: third.id, state: 'reserved', agent_id: 'agent-3' },
    ]);
  });

  test('setVerdict updates an active run, last call wins, and settle keeps it', async () => {
    const { id, runId, at } = await activeRun();

    const first = await executions.setVerdict(orgId, id, 'approved', at);
    expect(first?.verdict).toBe('approved');
    const later = new Date(++seqMoment).toISOString();
    const second = await executions.setVerdict(orgId, id, 'rejected', later);
    expect(second?.verdict).toBe('rejected');
    expect((await executions.findByRunId(orgId, runId))?.verdict).toBe('rejected');

    await journal.settleByRunId(orgId, runId, {
      outcome: 'completed',
      stopReason: null,
      settledAt: later,
    });
    expect((await executions.findByRunId(orgId, runId))?.verdict).toBe('rejected');
    expect(await executions.setVerdict(orgId, id, 'approved', later)).toBeNull();

    await executions.releaseByRunId(orgId, runId, later);
    expect(await executions.setVerdict(orgId, id, 'approved', later)).toBeNull();
  });

  test('setVerdict refuses a released reservation', async () => {
    const { id, at } = await activeRun();
    await executions.release(orgId, id, at);
    expect(await executions.setVerdict(orgId, id, 'approved', at)).toBeNull();
  });
});
