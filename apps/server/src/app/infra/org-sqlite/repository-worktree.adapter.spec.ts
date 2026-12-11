import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import {
  WorktreeBranchInUseException,
  WorktreeNotFoundException,
} from '../../domain/source/source.error.ts';
import {
  type PersistenceHarness,
  postgresHarness,
  RUN_POSTGRES,
  removeOrgRows,
  sqliteHarness,
  tempHome,
} from '../persistence/org-persistence.fixture.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { RepositoryWorktreeAdapter } from './repository-worktree.adapter.ts';

const NOW = '2026-10-22T00:00:00.000Z';
const HOME = tempHome('repository-worktrees');

function input(
  orgId: string,
  id: string,
  overrides?: { branch?: string; state?: 'creating' | 'ready' | 'failed' | 'removing' },
) {
  return {
    id,
    orgId,
    sourceId: 'src-1',
    hostId: 'host-1',
    branch: overrides?.branch ?? 'issue/1',
    baseCommit: null,
    path: `/work/${id}`,
    pathKey: `/work/${id}`,
    isPrimary: false,
    layoutVersion: 2 as const,
    state: overrides?.state ?? ('creating' as const),
    activeRunId: null,
    operationId: `op-${id}`,
    issueId: 'issue-1',
    lastErrorCode: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function worktreeSuite(createHarness: () => PersistenceHarness): void {
  let harness: PersistenceHarness;
  let adapter: RepositoryWorktreeAdapter;
  const orgIds: string[] = [];

  function org(label: string): string {
    const id = harness.orgId(label);
    orgIds.push(id);
    return id;
  }

  beforeAll(() => {
    harness = createHarness();
    bindOrgTransactions(new OrgTransactionStore(harness.provider, new RecordingLogger()));
    adapter = new RepositoryWorktreeAdapter(harness.provider);
  });

  afterAll(async () => {
    unbindOrgTransactions();
    await removeOrgRows(harness.provider, orgIds);
    await harness.close();
  });

  test('upserts, finds, lists and removes worktrees', async () => {
    const orgId = org('crud');
    const created = await adapter.upsert(input(orgId, 'wt-1'));
    expect(created.state).toBe('creating');
    expect(created.issueId).toBe('issue-1');

    const ready = await adapter.upsert({
      ...input(orgId, 'wt-1'),
      state: 'ready',
      baseCommit: 'abc123',
      activeRunId: 'run-1',
      updatedAt: '2026-10-22T00:01:00.000Z',
    });
    expect(ready.state).toBe('ready');
    expect(ready.baseCommit).toBe('abc123');

    expect((await adapter.findById(orgId, 'wt-1'))?.activeRunId).toBe('run-1');
    expect((await adapter.findByOperationId(orgId, 'op-wt-1'))?.id).toBe('wt-1');
    expect((await adapter.findActiveByBranch(orgId, 'src-1', 'host-1', 'issue/1'))?.id).toBe(
      'wt-1',
    );
    expect((await adapter.listForIssue(orgId, 'issue-1')).map((row) => row.id)).toEqual(['wt-1']);
    expect((await adapter.listForSource(orgId, 'src-1')).map((row) => row.id)).toEqual(['wt-1']);
    expect((await adapter.listForHost(orgId, 'src-1', 'host-1')).map((row) => row.id)).toEqual([
      'wt-1',
    ]);

    await adapter.setActiveRunId(orgId, 'wt-1', 'run-2', '2026-10-22T00:02:00.000Z');
    expect((await adapter.findById(orgId, 'wt-1'))?.activeRunId).toBe('run-2');
    await adapter.clearActiveRun(orgId, 'run-2', '2026-10-22T00:03:00.000Z');
    expect((await adapter.findById(orgId, 'wt-1'))?.activeRunId).toBeNull();

    await adapter.setState(orgId, 'wt-1', {
      state: 'failed',
      lastErrorCode: 'WORKTREE_CREATE_FAILED',
      updatedAt: '2026-10-22T00:04:00.000Z',
    });
    expect((await adapter.findById(orgId, 'wt-1'))?.state).toBe('failed');
    expect(await adapter.listForSource(orgId, 'src-1')).toEqual([]);

    await adapter.remove(orgId, 'wt-1');
    expect(await adapter.findById(orgId, 'wt-1')).toBeNull();
  });

  test('rejects a second active worktree on the same branch', async () => {
    const orgId = org('branch-guard');
    await adapter.upsert({ ...input(orgId, 'wt-a'), state: 'ready' });

    await expect(adapter.upsert(input(orgId, 'wt-b'))).rejects.toBeInstanceOf(
      WorktreeBranchInUseException,
    );
    expect((await adapter.listForSource(orgId, 'src-1')).map((row) => row.id)).toEqual(['wt-a']);

    await adapter.setState(orgId, 'wt-a', {
      state: 'failed',
      updatedAt: NOW,
    });
    const allowed = await adapter.upsert(input(orgId, 'wt-b'));
    expect(allowed.id).toBe('wt-b');
  });

  test('reports a missing worktree through the domain lookup', async () => {
    const orgId = org('missing');
    expect(await adapter.findById(orgId, 'missing')).toBeNull();
    await expect(adapter.clearActiveRun(orgId, 'run-x', NOW)).resolves.toBeUndefined();
    expect(await adapter.findByOperationId(orgId, 'missing')).toBeNull();
    expect(await adapter.findActiveByBranch(orgId, 'src-1', 'host-1', 'missing')).toBeNull();
  });

  test('keeps the same worktree id isolated between two orgs', async () => {
    const orgA = org('isolation-a');
    const orgB = org('isolation-b');
    await adapter.upsert({ ...input(orgA, 'wt-shared'), branch: 'issue/a' });
    await adapter.upsert({ ...input(orgB, 'wt-shared'), branch: 'issue/b' });

    expect((await adapter.findById(orgA, 'wt-shared'))?.branch).toBe('issue/a');
    expect((await adapter.findById(orgB, 'wt-shared'))?.branch).toBe('issue/b');
  });

  test('exposes the domain error type for missing rows', () => {
    expect(new WorktreeNotFoundException('wt-x').message).toContain('wt-x');
  });
}

describe('RepositoryWorktreeAdapter on SQLite', () => {
  worktreeSuite(() => sqliteHarness(HOME));
});

const describePostgres = RUN_POSTGRES ? describe : describe.skip;
describePostgres('RepositoryWorktreeAdapter on Postgres', () => {
  worktreeSuite(postgresHarness);
});
