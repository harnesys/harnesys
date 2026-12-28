import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AppConfig } from '../../../config.schema.ts';
import { MemoryActorStore } from '../../application/actors/actor-directory.fixture.ts';
import { ListThreadsUseCase } from '../../application/threads/list-threads.use-case.ts';
import {
  MemoryThreadMembers,
  MemoryThreads,
  memoryThread,
  StubThreadParticipants,
} from '../../application/threads/thread.fakes.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { HostFsLayoutAdapter } from '../fs-layout/host-fs-layout.adapter.ts';
import { IssueBoardRepositoryAdapter } from '../issues/board-repository.adapter.ts';
import { IssueRepositoryAdapter } from '../issues/issue-repository.adapter.ts';
import { invalidateOrgSqliteCache } from '../org-sqlite/org-sqlite-session.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { ThreadExportReaderAdapter } from './thread-export-reader.adapter.ts';
import { ThreadMemberRepositoryAdapter } from './thread-member-repository.adapter.ts';
import { ThreadReadStateRepositoryAdapter } from './thread-read-state-repository.adapter.ts';
import { ThreadRepositoryAdapter } from './thread-repository.adapter.ts';

const ORG = 'org-thread-sql';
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

const BASE_ISSUE = {
  orgId: ORG,
  description: '',
  statusKey: 'todo',
  priority: 3,
  type: 'task' as const,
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
  clientKey: null,
  archivedAt: null,
  createdAt: NOW,
  updatedAt: NOW,
};

const BASE_THREAD = {
  orgId: ORG,
  parentThreadId: null,
  forkAt: null,
  inheritedEventCount: 0,
  metadata: {},
  runProfileId: null,
  createdAt: NOW,
};

describe('Thread SQL pushdown, chunking, and export snapshot org join', () => {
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

  test('ListThreadsUseCase executes without opening a write transaction', async () => {
    const threads = new MemoryThreads();
    threads.seed(memoryThread({ id: 't-1', orgId: ORG, kind: 'chat', visibility: 'org' }));
    const actors = new MemoryActorStore();
    actors.rows.set(`${ORG}:user:u-1`, {
      id: 'actor-u-1',
      orgId: ORG,
      kind: 'user',
      refId: 'u-1',
      displayName: 'User 1',
      handle: 'u1',
      avatar: null,
      color: null,
      status: 'active',
      listed: true,
      createdAt: NOW,
      updatedAt: NOW,
    });
    const useCase = new ListThreadsUseCase(
      threads,
      new MemoryThreadMembers(),
      { listByThreads: async () => [] } as never,
      new StubThreadParticipants(),
      actors,
      { findByIds: async () => [] } as never,
      { list: async () => [] } as never,
      { listByIds: async () => [], listByOrg: async () => [] } as never,
      { listByOrg: async () => [] } as never,
    );
    const principal: Principal = {
      kind: 'user',
      userId: 'u-1',
      orgId: ORG,
      capabilities: ['desk.read'],
      isHostAdmin: false,
    };

    const result = await useCase.execute({ orgId: ORG, principal });

    expect(result.items.map((item) => item.id)).toEqual(['t-1']);
  });

  test('ThreadRepositoryAdapter.listFiltered pushes filters and pagination into SQL and chunks IN queries', async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-thread-sql-'));
    layout = new HostFsLayoutAdapter(configAt(home));
    provider = new SqlitePersistenceProvider(layout);
    const transactions = new OrgTransactionStore(provider, new RecordingLogger());
    bindOrgTransactions(transactions);

    const threads = new ThreadRepositoryAdapter(provider);
    const members = new ThreadMemberRepositoryAdapter(provider);
    const readStates = new ThreadReadStateRepositoryAdapter(provider);
    const boards = new IssueBoardRepositoryAdapter(provider, transactions);
    const issues = new IssueRepositoryAdapter(provider, transactions);

    for (const id of ['board-1', 'board-2']) {
      await boards.insert({
        id,
        orgId: ORG,
        name: id,
        description: '',
        color: 'slate',
        icon: 'kanban',
        statuses: [{ key: 'todo', label: 'Todo', category: 'backlog', order: 0, isEntry: true }],
        status: 'active',
        archivedAt: null,
        createdAt: NOW,
        updatedAt: NOW,
      });
    }
    await issues.insert({ ...BASE_ISSUE, id: 'issue-1', boardId: 'board-1', title: 'Issue 1' });
    await issues.insert({ ...BASE_ISSUE, id: 'issue-2', boardId: 'board-2', title: 'Issue 2' });

    await threads.insert({
      ...BASE_THREAD,
      id: 'chat-active',
      title: 'Active chat',
      kind: 'chat',
      updatedAt: '2026-06-01T00:00:01.000Z',
    });
    await threads.insert({
      ...BASE_THREAD,
      id: 'chat-archived',
      title: 'Archived chat',
      kind: 'chat',
      archivedAt: NOW,
      updatedAt: '2026-06-01T00:00:02.000Z',
    });
    await threads.insert({
      ...BASE_THREAD,
      id: 'issue-thread-1',
      title: 'Issue 1 thread',
      kind: 'issue',
      issueId: 'issue-1',
      updatedAt: '2026-06-01T00:00:03.000Z',
    });
    await threads.insert({
      ...BASE_THREAD,
      id: 'issue-thread-2',
      title: 'Issue 2 thread',
      kind: 'issue',
      issueId: 'issue-2',
      updatedAt: '2026-06-01T00:00:04.000Z',
    });

    const nonArchived = await threads.listFiltered(ORG, { includeArchived: false });
    expect(nonArchived.map((t) => t.id)).toEqual([
      'chat-active',
      'issue-thread-1',
      'issue-thread-2',
    ]);

    const board1Issues = await threads.listFiltered(ORG, {
      kinds: ['issue'],
      issueBoardId: 'board-1',
    });
    expect(board1Issues.map((t) => t.id)).toEqual(['issue-thread-1']);

    const paged = await threads.listFiltered(ORG, {
      includeArchived: false,
      limit: 1,
      offset: 1,
    });
    expect(paged.map((t) => t.id)).toEqual(['issue-thread-1']);

    const manyIds = [
      'chat-active',
      ...Array.from({ length: 1_150 }, (_, index) => `missing-${index}`),
    ];
    expect(await members.listByThreads(ORG, manyIds)).toEqual([]);
    expect(await readStates.listByThreads(ORG, manyIds)).toEqual([]);
    expect(await threads.threadIdsWithRunsForThreads(ORG, manyIds)).toEqual(new Set());
  });

  test('ThreadExportReaderAdapter.readSnapshots scopes snapshot join by org_id', async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-export-snap-'));
    layout = new HostFsLayoutAdapter(configAt(home));
    provider = new SqlitePersistenceProvider(layout);
    const transactions = new OrgTransactionStore(provider, new RecordingLogger());
    bindOrgTransactions(transactions);

    const session = await provider.openOrg(ORG);
    await session.kysely
      .insertInto('threads')
      .values({
        id: 't-export',
        org_id: ORG,
        title: 'Export',
        kind: 'chat',
        visibility: 'org',
        dm_key: null,
        last_thread_seq: 0,
        conversation_count: 0,
        parent_thread_id: null,
        fork_at: null,
        inherited_event_count: '0',
        metadata: '{}',
        issue_id: null,
        run_profile_id: null,
        workspace_ref: null,
        archived_at: null,
        created_at: NOW,
        updated_at: NOW,
      })
      .execute();
    await session.kysely
      .insertInto('runs')
      .values({
        run_id: 'shared-run-id',
        org_id: ORG,
        thread_id: 't-export',
        agent_id: null,
        agent_name: 'Agent',
        status: 'completed',
        interrupt_id: null,
        wait_fire_at: null,
        parent_run_id: null,
        attempt: 1,
        lease_instance_id: null,
        lease_expires_at: null,
        lease_epoch: 0,
        last_seq: 1,
        started_by_user_id: null,
        via: 'direct',
        on_node_id: null,
        created_at: NOW,
        updated_at: NOW,
      })
      .execute();
    await session.kysely
      .insertInto('run_snapshots')
      .values({
        run_id: 'shared-run-id',
        org_id: 'other-org',
        session_id: 't-export',
        status: 'completed',
        runtime_version: '1',
        updated_at: 1,
        snapshot: '{"other":true}',
      })
      .execute();

    const reader = new ThreadExportReaderAdapter(provider);
    expect(await reader.readSnapshots(ORG, 't-export')).toEqual([]);
  });
});
