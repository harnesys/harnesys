import { describe, expect, test } from 'bun:test';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { OLD, ORG, setupArchiveCascade } from './archive-cascade.test-fixture.ts';
import { issueRecord } from './dispatch-issue-execution.fakes.ts';

function boardRecord(
  overrides: Partial<IssueBoardRecord> & Pick<IssueBoardRecord, 'id'>,
): IssueBoardRecord {
  return {
    orgId: ORG,
    name: 'Board',
    description: '',
    color: '#000000',
    icon: 'box',
    status: 'active',
    archivedAt: null,
    createdAt: OLD,
    updatedAt: OLD,
    statuses: [],
    rules: [],
    ...overrides,
  };
}

describe('SetIssueBoardArchiveUseCase cascade', () => {
  test('archives board issues and threads, then restores them on unarchive', async () => {
    const h = setupArchiveCascade();
    h.boards.seed(boardRecord({ id: 'board-1' }));
    h.boards.seed(boardRecord({ id: 'board-2' }));
    h.issues.seed(issueRecord({ id: 'issue-a', boardId: 'board-1' }));
    h.issues.seed(issueRecord({ id: 'issue-b', boardId: 'board-1', parentIssueId: 'issue-a' }));
    h.issues.seed(issueRecord({ id: 'issue-other', boardId: 'board-2' }));
    h.threads.seed({ id: 'thread-a', issueId: 'issue-a' });
    h.threads.seed({ id: 'thread-b', issueId: 'issue-b' });
    h.threads.seed({ id: 'thread-other', issueId: 'issue-other' });

    const archived = await h.setBoardArchive.execute({
      orgId: ORG,
      boardId: 'board-1',
      archived: true,
    });

    expect(archived.board.status).toBe('archived');
    expect(archived.board.archivedAt).not.toBeNull();
    expect(archived.board.id).toBe('board-1');
    expect(h.boards.rows.get('board-2')?.status).toBe('active');
    expect(h.boards.rows.get('board-2')?.archivedAt).toBeNull();
    expect(h.issues.rows.get('issue-a')?.archivedAt).not.toBeNull();
    expect(h.issues.rows.get('issue-b')?.archivedAt).not.toBeNull();
    expect(h.issues.rows.get('issue-other')?.archivedAt).toBeNull();
    expect(h.threads.rows.get('thread-a')?.archivedAt).not.toBeNull();
    expect(h.threads.rows.get('thread-b')?.archivedAt).not.toBeNull();
    expect(h.threads.rows.get('thread-other')?.archivedAt).toBeNull();
    expect(h.cancels.sort()).toEqual([
      'script:issue-a',
      'script:issue-b',
      'workflow:issue-a',
      'workflow:issue-b',
    ]);
    expect(h.boardEvents().at(-1)?.board.status).toBe('archived');

    h.published.length = 0;
    const restored = await h.setBoardArchive.execute({
      orgId: ORG,
      boardId: 'board-1',
      archived: false,
    });

    expect(restored.board.status).toBe('active');
    expect(restored.board.archivedAt).toBeNull();
    expect(h.issues.rows.get('issue-a')?.archivedAt).toBeNull();
    expect(h.issues.rows.get('issue-b')?.archivedAt).toBeNull();
    expect(h.threads.rows.get('thread-a')?.archivedAt).toBeNull();
    expect(h.threads.rows.get('thread-b')?.archivedAt).toBeNull();
    expect(h.threads.rows.get('thread-other')?.archivedAt).toBeNull();
    expect(h.published.map((item) => item.id).sort()).toEqual(['thread-a', 'thread-b']);
    expect(h.cancels).toHaveLength(4);
    expect(h.boardEvents().at(-1)?.board.status).toBe('active');
  });
});
