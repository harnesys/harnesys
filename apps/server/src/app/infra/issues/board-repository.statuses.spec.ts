import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BoardStatusInput } from '@harnesys/contracts';
import { BOARD_TEMPLATES } from '@harnesys/contracts';
import {
  BoardValidationException,
  StatusNotEmptyException,
} from '../../domain/issue/board.error.ts';
import type { IssueInsert } from '../../domain/issue/issue.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { IssueBoardRepositoryAdapter } from './board-repository.adapter.ts';
import { createTestLayout, insertTestBoard } from './board-repository.test-layout.ts';
import { IssueRepositoryAdapter } from './issue-repository.adapter.ts';

let testOrgSeq = 0;

describe('IssueBoardRepositoryAdapter statuses (sqlite)', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-board-statuses-'));
  const layout = createTestLayout(home);
  const provider = new SqlitePersistenceProvider(layout);
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());
  const adapter = new IssueBoardRepositoryAdapter(provider, transactions);
  const issues = new IssueRepositoryAdapter(provider, transactions);
  let orgId = '';
  let boardId = '';

  afterAll(() => {
    rmSync(home, { recursive: true, force: true });
  });

  beforeEach(async () => {
    testOrgSeq += 1;
    orgId = `22222222-2222-4222-8222-${String(testOrgSeq).padStart(12, '0')}`;
    layout.ensureOrgDir(orgId);
    await provider.openOrg(orgId);
  });

  test('insert with dev template persists six statuses and roundtrips', async () => {
    boardId = await insertTestBoard(
      adapter,
      orgId,
      BOARD_TEMPLATES.dev.statuses.map((status) => ({ ...status })),
    );
    const board = await adapter.findById(orgId, boardId);
    expect(board?.statuses.map((status) => status.key)).toEqual([
      'backlog',
      'todo',
      'in_progress',
      'in_review',
      'done',
      'cancelled',
    ]);
    expect(board?.statuses.filter((status) => status.isEntry)).toHaveLength(1);
  });

  test('addStatus appends and keeps single entry', async () => {
    boardId = await insertTestBoard(
      adapter,
      orgId,
      BOARD_TEMPLATES.simple.statuses.map((status) => ({ ...status })),
    );
    const input: BoardStatusInput = { key: 'icebox', label: 'Icebox', isEntry: true };
    const added = await adapter.addStatus(orgId, boardId, input);
    expect(added.key).toBe('icebox');
    const board = await adapter.findById(orgId, boardId);
    expect(board?.statuses.map((status) => status.key)).toEqual([
      'todo',
      'doing',
      'done',
      'icebox',
    ]);
    expect(board?.statuses.filter((status) => status.isEntry).map((s) => s.key)).toEqual([
      'icebox',
    ]);
  });

  test('removeStatus with live issues throws StatusNotEmpty, moves then deletes', async () => {
    boardId = await insertTestBoard(
      adapter,
      orgId,
      BOARD_TEMPLATES.simple.statuses.map((status) => ({ ...status })),
    );
    const now = new Date().toISOString();
    const rec: IssueInsert = {
      id: crypto.randomUUID(),
      orgId,
      boardId,
      title: 'Live',
      description: '',
      statusKey: 'doing',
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
      createdAt: now,
      updatedAt: now,
    };
    await issues.insert(rec);
    await expect(adapter.removeStatus(orgId, boardId, 'doing')).rejects.toThrow(
      StatusNotEmptyException,
    );
    await issues.update(orgId, rec.id, { statusKey: 'done' });
    await adapter.removeStatus(orgId, boardId, 'doing');
    expect((await adapter.findById(orgId, boardId))?.statuses.map((status) => status.key)).toEqual([
      'todo',
      'done',
    ]);
  });

  test('removeStatus that would break invariants throws BoardValidation', async () => {
    boardId = await insertTestBoard(adapter, orgId, [
      { key: 'backlog', label: 'Backlog', category: 'backlog', order: 0, isEntry: true },
      { key: 'done', label: 'Done', category: 'finished', order: 1, isEntry: false },
    ]);
    await expect(adapter.removeStatus(orgId, boardId, 'backlog')).rejects.toThrow(
      BoardValidationException,
    );
    await expect(adapter.removeStatus(orgId, boardId, 'done')).rejects.toThrow(
      BoardValidationException,
    );
  });
});
