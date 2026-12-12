import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BOARD_TEMPLATES } from '@harnesys/contracts';
import { IssueClientKeyDuplicateException } from '../../domain/issue/issue.error.ts';
import type { IssueInsert } from '../../domain/issue/issue.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { IssueBoardRepositoryAdapter } from './board-repository.adapter.ts';
import { createTestLayout, insertTestBoard } from './board-repository.test-layout.ts';
import { IssueRepositoryAdapter } from './issue-repository.adapter.ts';

let testOrgSeq = 0;

describe('IssueRepositoryAdapter status entry + clientKey (sqlite)', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-issue-status-entry-'));
  const layout = createTestLayout(home);
  const provider = new SqlitePersistenceProvider(layout);
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());
  const boards = new IssueBoardRepositoryAdapter(provider, transactions);
  const issues = new IssueRepositoryAdapter(provider, transactions);
  let orgId = '';
  let boardId = '';

  afterAll(() => {
    rmSync(home, { recursive: true, force: true });
  });

  beforeEach(async () => {
    testOrgSeq += 1;
    orgId = `33333333-3333-4333-8333-${String(testOrgSeq).padStart(12, '0')}`;
    layout.ensureOrgDir(orgId);
    await provider.openOrg(orgId);
    boardId = await insertTestBoard(
      boards,
      orgId,
      BOARD_TEMPLATES.dev.statuses.map((status) => ({ ...status })),
    );
  });

  function issueInsert(clientKey?: string): IssueInsert {
    const now = new Date().toISOString();
    return {
      id: crypto.randomUUID(),
      orgId,
      boardId,
      title: 'Card',
      description: '',
      statusKey: 'backlog',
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
      archivedAt: null,
      ...(clientKey === undefined ? {} : { clientKey }),
      createdAt: now,
      updatedAt: now,
    };
  }

  test('insert sets status_entered_at to createdAt', async () => {
    const rec = issueInsert();
    const stored = await issues.insert(rec);
    expect(stored.statusEnteredAt).toBe(rec.createdAt);
    expect((await issues.findById(orgId, rec.id))?.statusEnteredAt).toBe(rec.createdAt);
  });

  test('status transition writes status_entered_at; comment-like edit keeps it', async () => {
    const rec = issueInsert();
    await issues.insert(rec);
    const movedAt = new Date(Date.now() + 1000).toISOString();
    await issues.update(orgId, rec.id, { statusKey: 'in_progress', updatedAt: movedAt });
    expect((await issues.findById(orgId, rec.id))?.statusEnteredAt).toBe(movedAt);

    const commentEditAt = new Date(Date.now() + 2000).toISOString();
    await issues.update(orgId, rec.id, { description: 'edited', updatedAt: commentEditAt });
    expect((await issues.findById(orgId, rec.id))?.statusEnteredAt).toBe(movedAt);

    await issues.update(orgId, rec.id, {
      statusKey: 'in_progress',
      updatedAt: commentEditAt,
    });
    expect((await issues.findById(orgId, rec.id))?.statusEnteredAt).toBe(movedAt);
  });

  test('re-entry after leaving a status writes a new status_entered_at', async () => {
    const rec = issueInsert();
    await issues.insert(rec);
    const firstEntry = new Date(Date.now() + 1000).toISOString();
    const reEntry = new Date(Date.now() + 2000).toISOString();
    await issues.update(orgId, rec.id, { statusKey: 'in_progress', updatedAt: firstEntry });
    await issues.update(orgId, rec.id, { statusKey: 'backlog', updatedAt: reEntry });
    expect((await issues.findById(orgId, rec.id))?.statusEnteredAt).toBe(reEntry);
  });

  test('clientKey roundtrips and findByBoardAndClientKey resolves it', async () => {
    const rec = issueInsert('morning-cron-2026-12-10');
    await issues.insert(rec);
    expect((await issues.findById(orgId, rec.id))?.clientKey).toBe('morning-cron-2026-12-10');
    const found = await issues.findByBoardAndClientKey(orgId, boardId, 'morning-cron-2026-12-10');
    expect(found?.id).toBe(rec.id);
    expect(await issues.findByBoardAndClientKey(orgId, boardId, 'missing-key')).toBeUndefined();
  });

  test('duplicate clientKey on the same board is rejected with a typed error', async () => {
    await issues.insert(issueInsert('same-key'));
    await expect(issues.insert(issueInsert('same-key'))).rejects.toThrow(
      IssueClientKeyDuplicateException,
    );
  });

  test('issues without clientKey never collide and are not found by key', async () => {
    const first = issueInsert();
    const second = issueInsert();
    await issues.insert(first);
    await issues.insert(second);
    expect((await issues.findById(orgId, second.id))?.clientKey).toBeNull();
    expect(await issues.findByBoardAndClientKey(orgId, boardId, '')).toBeUndefined();
  });
});
