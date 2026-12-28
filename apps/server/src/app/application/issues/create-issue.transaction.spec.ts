import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AppConfig } from '../../../config.schema.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { HostFsLayoutAdapter } from '../../infra/fs-layout/host-fs-layout.adapter.ts';
import { IssueBoardRepositoryAdapter } from '../../infra/issues/board-repository.adapter.ts';
import { IssueAssignmentAdapter } from '../../infra/issues/issue-assignment.adapter.ts';
import { IssueDependencyRepositoryAdapter } from '../../infra/issues/issue-dependency-repository.adapter.ts';
import { IssueRepositoryAdapter } from '../../infra/issues/issue-repository.adapter.ts';
import { ActorDirectoryAdapter } from '../../infra/org-sqlite/actor-directory.adapter.ts';
import { invalidateOrgSqliteCache } from '../../infra/org-sqlite/org-sqlite-session.ts';
import { RecordingLogger } from '../../infra/persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../../infra/persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../../infra/persistence/transaction/org-transaction.store.ts';
import { AssignmentService } from './assignment.service.ts';
import { CreateIssueUseCase } from './create-issue.use-case.ts';

const ORG = 'org-issue-tx';
const NOW = '2026-06-01T00:00:00.000Z';

function configAt(home: string): AppConfig {
  return {
    environment: 'test',
    server: { host: '127.0.0.1', port: 47474, api: { prefix: 'api', version: undefined } },
    app: { name: 'test', version: '0.0.0' },
    harnesys: { home, masterKey: '', publicUrl: '', previewSubdomainPrefix: 'preview' },
    githubApp: {
      appId: '',
      privateKey: '',
      clientId: '',
      clientSecret: '',
      webhookSecret: '',
      appSlug: '',
    },
  };
}

describe('CreateIssueUseCase transactional insertIssue', () => {
  let home = '';
  let layout: HostFsLayoutAdapter;
  let provider: SqlitePersistenceProvider | undefined;

  afterEach(async () => {
    unbindOrgTransactions();
    if (home) {
      invalidateOrgSqliteCache(layout, ORG);
    }
    await provider?.onModuleDestroy();
    provider = undefined;
    if (home) {
      rmSync(home, { recursive: true, force: true });
      home = '';
    }
  });

  test('rolls back inserted issue when dependency insertion fails and allows clean clientKey retry', async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-create-issue-tx-'));
    layout = new HostFsLayoutAdapter(configAt(home));
    provider = new SqlitePersistenceProvider(layout);
    const transactions = new OrgTransactionStore(provider, new RecordingLogger());
    bindOrgTransactions(transactions);

    const boards = new IssueBoardRepositoryAdapter(provider, transactions);
    const issues = new IssueRepositoryAdapter(provider, transactions);
    const dependencies = new IssueDependencyRepositoryAdapter(provider);
    const actors = new ActorDirectoryAdapter(provider);
    const assignmentStore = new IssueAssignmentAdapter(provider, transactions);
    const assignments = new AssignmentService(
      issues,
      assignmentStore,
      { findActiveByIssue: async () => null } as never,
      { stopActiveRun: async () => {} } as never,
      actors,
      { findById: async () => undefined } as never,
      { findById: async () => undefined } as never,
      { listByActor: async () => [], listByDepartment: async () => [] } as never,
      { emit: () => {} } as never,
      { humanAssigned: async () => {}, departed: async () => {} } as never,
      transactions,
    );

    const board = await boards.insert({
      id: 'board-1',
      orgId: ORG,
      name: 'Board',
      description: '',
      color: 'slate',
      icon: 'kanban',
      statuses: [{ key: 'todo', label: 'Todo', category: 'backlog', order: 0, isEntry: true }],
      status: 'active',
      archivedAt: null,
      createdAt: NOW,
      updatedAt: NOW,
    });

    const emitted: unknown[] = [];
    const useCase = new CreateIssueUseCase(
      issues,
      boards,
      dependencies,
      { findById: async () => undefined } as never,
      { listByOrg: async () => [] } as never,
      { findActiveByIssue: async () => null } as never,
      { listByIssue: async () => [] } as never,
      { fire: async () => ({ runId: null }) } as never,
      {
        emit: (_orgId: string, event: unknown) => {
          emitted.push(event);
        },
      } as never,
      { wake: () => {} } as never,
      { findById: async () => undefined } as never,
      { getDefault: async () => undefined } as never,
      { findActiveByBranch: async () => null } as never,
      { get: () => ({ id: 'host-1', name: 'local' }) } as never,
      {} as never,
      {} as never,
      assignments,
      actors,
      { resolve: async () => null } as never,
      { one: async (_orgId: string, issue: unknown) => issue } as never,
      { snapshot: async () => ({}) } as never,
      { notify: async () => {} } as never,
      {} as never,
      { get: async () => ({ timezone: 'UTC' }) } as never,
      transactions,
      new RecordingLogger(),
    );

    await expect(
      useCase.execute({
        orgId: ORG,
        body: {
          boardId: board.id,
          title: 'Needs missing dep',
          clientKey: 'ck-atomic',
          dependencies: [{ dependsOnIssueId: 'missing-issue-id' }],
          deferRules: true,
        },
      }),
    ).rejects.toThrow('missing-issue-id');

    // Issue row must have been rolled back cleanly.
    expect(await issues.listByOrg(ORG)).toEqual([]);
    expect(await issues.findByBoardAndClientKey(ORG, board.id, 'ck-atomic')).toBeUndefined();
    expect(emitted).toEqual([]);

    // Retrying with the same clientKey succeeds cleanly.
    const retried = await useCase.execute({
      orgId: ORG,
      body: {
        boardId: board.id,
        title: 'Clean retry',
        clientKey: 'ck-atomic',
        deferRules: true,
      },
    });
    expect(retried.created).toBe(true);
    expect(await issues.listByOrg(ORG)).toHaveLength(1);
  });
});
