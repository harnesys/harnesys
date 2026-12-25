import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { createTestLayout } from '../issues/board-repository.test-layout.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { UsageAdapter } from './usage.adapter.ts';

class FakeUsers extends UserRepository {
  async insert(): Promise<void> {}
  async findByLogin(): Promise<null> {
    return null;
  }
  async findById(): Promise<null> {
    return null;
  }
  async updatePasswordHash(): Promise<void> {}
  async updateProfile(): Promise<void> {}
  async count(): Promise<number> {
    return 0;
  }
  async upsertSync(): Promise<void> {}
  async listByOrg(): Promise<never[]> {
    return [];
  }
}

class FakeMemberships extends MembershipRepository {
  async upsert(): Promise<void> {}
  async upsertSync(): Promise<void> {}
  async findByUserAndOrg(): Promise<null> {
    return null;
  }
  async listByUser(): Promise<never[]> {
    return [];
  }
  async listByOrg(): Promise<never[]> {
    return [];
  }
  async remove(): Promise<void> {}
}

const orgId = 'org-workflow-usage';
const now = '2026-10-21T10:00:00.000Z';
const from = '2026-10-01T00:00:00.000Z';
const to = '2026-10-31T23:59:59.999Z';

describe('UsageAdapter workflow attribution', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-usage-workflows-'));
  const provider = new SqlitePersistenceProvider(createTestLayout(home));
  const adapter = new UsageAdapter(provider, new FakeUsers(), new FakeMemberships());

  beforeAll(async () => {
    bindOrgTransactions(new OrgTransactionStore(provider, new RecordingLogger()));
    const session = await provider.openOrg(orgId);
    session.sqlite.exec(`
      INSERT INTO threads (id, org_id, title, created_at, updated_at)
      VALUES ('origin-thread', '${orgId}', 'Origin', '${now}', '${now}');
      INSERT INTO workflow_definitions (id, org_id, slug, name, status, created_at, updated_at)
      VALUES ('wf-def-1', '${orgId}', 'lab-llm', 'LAB — LLM node', 'active', '${now}', '${now}');
      INSERT INTO workflow_runs (id, org_id, definition_id, version_id, origin, status, outcome, stop_reason, created_at)
      VALUES ('wf-run-1', '${orgId}', 'wf-def-1', 'wf-version-1', 'api', 'failed', 'failed', 'step-error', '${now}');
      INSERT INTO workflow_steps (id, org_id, run_id, path_key, node_id, node_type, status, input_hash, started_at)
      VALUES
        ('wf-step-llm', '${orgId}', 'wf-run-1', 'root/llm:translate', 'translate', 'llm', 'failed', 'hash-1', '${now}'),
        ('wf-step-agent', '${orgId}', 'wf-run-1', 'root/agent:research', 'research', 'agent', 'ok', 'hash-2', '${now}');
      INSERT INTO workflow_step_attempts (id, org_id, step_id, attempt, status, child_run_id, child_thread_id, started_at)
      VALUES ('wf-attempt-1', '${orgId}', 'wf-step-agent', 1, 'ok', 'child-run-1', 'hidden-thread-1', '${now}');
    `);
    await adapter.record(orgId, {
      id: 'usage-wf-llm',
      ts: '2026-10-21T11:00:00.000Z',
      threadId: 'origin-thread',
      purpose: 'workflow.llm',
      runId: 'wf-run-1',
      model: 'gpt-4.1-mini',
      inputTokens: 100,
      outputTokens: 20,
      costUsd: 1.5,
      pricingSource: 'catalog',
    });
    await adapter.record(orgId, {
      id: 'usage-wf-agent',
      ts: '2026-10-21T11:05:00.000Z',
      threadId: 'hidden-thread-1',
      purpose: 'run.chat',
      agentId: 'agent-1',
      runId: 'child-run-1',
      model: 'gpt-4.1-mini',
      inputTokens: 50,
      outputTokens: 10,
      costUsd: 0.5,
      pricingSource: 'catalog',
    });
    await adapter.record(orgId, {
      id: 'usage-plain-agent',
      ts: '2026-10-21T12:00:00.000Z',
      purpose: 'run.chat',
      agentId: 'agent-1',
      runId: 'plain-run-1',
      model: 'gpt-4.1-mini',
      inputTokens: 1000,
      outputTokens: 100,
      costUsd: 4,
      pricingSource: 'catalog',
    });
  });

  afterAll(() => {
    unbindOrgTransactions();
    rmSync(home, { recursive: true, force: true });
  });

  test('workflow grouping includes direct llm usage and agent steps run by workflows', async () => {
    const report = await adapter.report(orgId, {
      orgId,
      groupBy: 'workflow',
      from,
      to,
    });
    expect(report.range.groupBy).toBe('workflow');
    expect(report.rows).toHaveLength(1);
    expect(report.rows[0]).toMatchObject({
      key: 'wf-def-1',
      label: 'LAB — LLM node',
      inputTokens: 150,
      outputTokens: 30,
      costUsd: 2,
      calls: 2,
      runs: 1,
    });
    expect(report.totals.costUsd).toBe(6);
  });

  test('runs report resolves workflow runs, names and status for workflow usage', async () => {
    const report = await adapter.runsReport(orgId, { orgId, from, to });
    const workflowRow = report.rows.find((row) => row.runId === 'wf-run-1');
    expect(workflowRow).toMatchObject({
      runId: 'wf-run-1',
      threadId: null,
      workflowId: 'wf-def-1',
      workflowName: 'LAB — LLM node',
      agentId: 'agent-1',
      model: 'gpt-4.1-mini',
      purpose: 'mixed',
      inputTokens: 150,
      outputTokens: 30,
      costUsd: 2,
      calls: 2,
      status: 'failed',
      outcome: 'failed',
      stopReason: 'step-error',
    });
    const plainRow = report.rows.find((row) => row.runId === 'plain-run-1');
    expect(plainRow).toMatchObject({
      workflowId: null,
      workflowName: null,
      agentId: 'agent-1',
      purpose: 'run.chat',
      costUsd: 4,
    });
    expect(report.totals.runs).toBe(2);
    expect(report.rowsTotal).toBe(2);
  });
});
