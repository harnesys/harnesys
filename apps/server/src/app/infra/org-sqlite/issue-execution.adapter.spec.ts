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

describe('IssueExecutionAdapter verdict (sqlite)', () => {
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
