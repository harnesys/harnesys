import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AppConfig } from '../../../config.schema.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { HostFsLayoutAdapter } from '../fs-layout/host-fs-layout.adapter.ts';
import { ActorDirectoryAdapter } from '../org-sqlite/actor-directory.adapter.ts';
import { invalidateOrgSqliteCache } from '../org-sqlite/org-sqlite-session.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { IssueBoardRepositoryAdapter } from './board-repository.adapter.ts';
import { IssueAssignmentAdapter } from './issue-assignment.adapter.ts';
import { IssueAttachmentRepositoryAdapter } from './issue-attachment-repository.adapter.ts';
import { IssueCommentRepositoryAdapter } from './issue-comment-repository.adapter.ts';
import { IssueDependencyRepositoryAdapter } from './issue-dependency-repository.adapter.ts';
import { IssueRepositoryAdapter } from './issue-repository.adapter.ts';

const ORG = 'org-issue-filter';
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

describe('IssueRepositoryAdapter SQL pushdown and scoped count/dependency queries', () => {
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

  test('filters by board, status, archived, assigneeActorId, and assigneeKind in SQL', async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-issue-filter-'));
    layout = new HostFsLayoutAdapter(configAt(home));
    provider = new SqlitePersistenceProvider(layout);
    const transactions = new OrgTransactionStore(provider, new RecordingLogger());
    bindOrgTransactions(transactions);

    const boards = new IssueBoardRepositoryAdapter(provider, transactions);
    const issues = new IssueRepositoryAdapter(provider, transactions);
    const actors = new ActorDirectoryAdapter(provider);
    const assignments = new IssueAssignmentAdapter(provider, transactions);
    const attachments = new IssueAttachmentRepositoryAdapter(provider);
    const comments = new IssueCommentRepositoryAdapter(provider);
    const dependencies = new IssueDependencyRepositoryAdapter(provider);

    await boards.insert({
      id: 'b-1',
      orgId: ORG,
      name: 'B1',
      description: '',
      color: 'slate',
      icon: 'kanban',
      statuses: [
        { key: 'todo', label: 'Todo', category: 'backlog', order: 0, isEntry: true },
        { key: 'done', label: 'Done', category: 'finished', order: 1, isEntry: false },
      ],
      status: 'active',
      archivedAt: null,
      createdAt: NOW,
      updatedAt: NOW,
    });
    await boards.insert({
      id: 'b-2',
      orgId: ORG,
      name: 'B2',
      description: '',
      color: 'slate',
      icon: 'kanban',
      statuses: [{ key: 'todo', label: 'Todo', category: 'backlog', order: 0, isEntry: true }],
      status: 'active',
      archivedAt: null,
      createdAt: NOW,
      updatedAt: NOW,
    });

    const userActor = await actors.create({
      orgId: ORG,
      kind: 'user',
      refId: 'user-1',
      displayName: 'User 1',
      handle: 'u1',
      avatar: null,
      color: null,
      status: 'active',
      listed: true,
    });
    const agentActor = await actors.create({
      orgId: ORG,
      kind: 'agent',
      refId: 'agent-1',
      displayName: 'Agent 1',
      handle: 'a1',
      avatar: null,
      color: null,
      status: 'active',
      listed: true,
    });

    const baseIssue = {
      orgId: ORG,
      description: '',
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

    await issues.insert({ ...baseIssue, id: 'i-u', boardId: 'b-1', title: 'U', statusKey: 'todo' });
    await issues.insert({ ...baseIssue, id: 'i-a', boardId: 'b-1', title: 'A', statusKey: 'done' });
    await issues.insert({
      ...baseIssue,
      id: 'i-arch',
      boardId: 'b-1',
      title: 'Arch',
      statusKey: 'todo',
      archivedAt: NOW,
    });
    await issues.insert({
      ...baseIssue,
      id: 'i-b2',
      boardId: 'b-2',
      title: 'B2',
      statusKey: 'todo',
    });

    await assignments.write({
      orgId: ORG,
      issueId: 'i-u',
      fromActorId: null,
      toActorId: userActor.id,
      byActorId: null,
      reason: 'create',
      at: NOW,
    });
    await assignments.write({
      orgId: ORG,
      issueId: 'i-a',
      fromActorId: null,
      toActorId: agentActor.id,
      byActorId: null,
      reason: 'create',
      at: NOW,
    });

    await attachments.insert({
      id: 'att-1',
      orgId: ORG,
      issueId: 'i-u',
      kind: 'file',
      name: 'a.txt',
      mediaType: 'text/plain',
      kindMedia: 'file',
      sizeBytes: 3,
      path: 'a.txt',
      sourceId: null,
      sourcePath: null,
      createdAt: NOW,
    });
    await comments.insert({
      id: 'c-1',
      orgId: ORG,
      issueId: 'i-u',
      authorType: 'human',
      authorAgentId: null,
      authorActorId: userActor.id,
      body: 'hi',
      createdAt: NOW,
    });
    await dependencies.insert({
      orgId: ORG,
      issueId: 'i-u',
      dependsOnIssueId: 'i-b2',
      type: 'blocks',
      createdAt: NOW,
    });

    expect((await issues.listByBoard(ORG, 'b-2')).map((i) => i.id)).toEqual(['i-b2']);
    expect((await issues.listFiltered(ORG, { boardId: 'b-1' })).map((i) => i.id).sort()).toEqual([
      'i-a',
      'i-u',
    ]);
    expect(
      (await issues.listFiltered(ORG, { boardId: 'b-1', includeArchived: true }))
        .map((i) => i.id)
        .sort(),
    ).toEqual(['i-a', 'i-arch', 'i-u']);
    expect(
      (await issues.listFiltered(ORG, { boardId: 'b-1', statusKey: 'done' })).map((i) => i.id),
    ).toEqual(['i-a']);
    expect(
      (await issues.listFiltered(ORG, { assigneeActorId: userActor.id })).map((i) => i.id),
    ).toEqual(['i-u']);
    expect((await issues.listFiltered(ORG, { assigneeKind: 'agent' })).map((i) => i.id)).toEqual([
      'i-a',
    ]);
    expect((await issues.listFiltered(ORG, { assigneeKind: 'none' })).map((i) => i.id)).toEqual([
      'i-b2',
    ]);

    expect(await attachments.countsByIssues(ORG, ['i-u', 'i-a'])).toEqual([
      { issueId: 'i-u', count: 1 },
    ]);
    expect(await comments.countsByIssues(ORG, ['i-u', 'i-a'])).toEqual([
      { issueId: 'i-u', count: 1 },
    ]);
    expect(await dependencies.listByIssues(ORG, ['i-u'])).toHaveLength(1);
    expect(await dependencies.listByIssues(ORG, ['i-a'])).toEqual([]);

    await issues.insert({
      ...baseIssue,
      id: 'i-search-auth',
      boardId: 'b-2',
      title: 'Fix Authentication Token',
      description: 'Login flow returns an expired session token',
      statusKey: 'todo',
    });
    await issues.insert({
      ...baseIssue,
      id: 'i-search-billing',
      boardId: 'b-2',
      title: 'Billing export',
      description: 'Monthly invoices and payments CSV',
      statusKey: 'todo',
    });
    const searched = async (query: string) =>
      (await issues.listFiltered(ORG, { boardId: 'b-2', query })).map((issue) => issue.id).sort();
    expect(await searched('auth')).toEqual(['i-search-auth']);
    expect(await searched('TOKEN')).toEqual(['i-search-auth']);
    expect(await searched('invoice')).toEqual(['i-search-billing']);
    expect(await searched('auth expired')).toEqual(['i-search-auth']);
    expect(await searched('auth invoice')).toEqual([]);
    expect(await searched('missing')).toEqual([]);
    expect(await searched('')).toEqual(['i-b2', 'i-search-auth', 'i-search-billing']);

    await issues.update(ORG, 'i-search-auth', {
      title: 'Rotate signing keys',
      description: 'Credentials are refreshed nightly',
    });
    expect(await searched('auth')).toEqual([]);
    expect(await searched('rotate credential')).toEqual(['i-search-auth']);
  });
});
