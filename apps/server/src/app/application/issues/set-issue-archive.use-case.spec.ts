import { describe, expect, test } from 'bun:test';
import { memoryThread } from '../threads/thread.fakes.ts';
import { OLD, ORG, setupArchiveCascade } from './archive-cascade.test-fixture.ts';
import { issueRecord } from './dispatch-issue-execution.fakes.ts';

describe('SetIssueArchiveUseCase cascade', () => {
  test('archives linked threads and child issues, cancels runs, and restores on unarchive', async () => {
    const h = setupArchiveCascade();
    h.issues.seed(issueRecord({ id: 'root', boardId: 'board-1' }));
    h.issues.seed(issueRecord({ id: 'child', boardId: 'board-1', parentIssueId: 'root' }));
    h.issues.seed(issueRecord({ id: 'grandchild', boardId: 'board-2', parentIssueId: 'child' }));
    h.threads.seed({ id: 'root-thread', issueId: 'root' });
    h.threads.seed({ id: 'child-thread', issueId: 'child' });
    h.threads.seed({ id: 'root-old-thread', issueId: 'root', archivedAt: OLD });
    h.threads.seed({ id: 'unrelated-thread', issueId: 'other' });

    const archived = await h.setIssueArchive.execute({
      orgId: ORG,
      issueId: 'root',
      archived: true,
    });

    expect(archived.issue.archivedAt).not.toBeNull();
    for (const id of ['root', 'child', 'grandchild']) {
      expect(h.issues.rows.get(id)?.archivedAt).not.toBeNull();
    }
    expect(h.threads.rows.get('root-thread')?.archivedAt).not.toBeNull();
    expect(h.threads.rows.get('child-thread')?.archivedAt).not.toBeNull();
    expect(h.threads.rows.get('root-old-thread')?.archivedAt).toBe(OLD);
    expect(h.threads.rows.get('unrelated-thread')?.archivedAt).toBeNull();
    expect(h.published.map((item) => item.id).sort()).toEqual(['child-thread', 'root-thread']);
    expect(h.cancels.sort()).toEqual([
      'script:child',
      'script:grandchild',
      'script:root',
      'workflow:child',
      'workflow:grandchild',
      'workflow:root',
    ]);
    expect(
      h
        .issueEvents()
        .map((event) => event.issue.id)
        .sort(),
    ).toEqual(['child', 'grandchild', 'root']);
    for (const event of h.issueEvents()) {
      expect(event.issue.archivedAt).not.toBeNull();
    }

    h.published.length = 0;
    const restored = await h.setIssueArchive.execute({
      orgId: ORG,
      issueId: 'root',
      archived: false,
    });

    expect(restored.issue.archivedAt).toBeNull();
    for (const id of ['root', 'child', 'grandchild']) {
      expect(h.issues.rows.get(id)?.archivedAt).toBeNull();
    }
    expect(h.threads.rows.get('root-thread')?.archivedAt).toBeNull();
    expect(h.threads.rows.get('child-thread')?.archivedAt).toBeNull();
    expect(h.threads.rows.get('root-old-thread')?.archivedAt).toBeNull();
    expect(h.threads.rows.get('unrelated-thread')?.archivedAt).toBeNull();
    expect(h.published.map((item) => item.id).sort()).toEqual([
      'child-thread',
      'root-old-thread',
      'root-thread',
    ]);
    expect(h.cancels).toHaveLength(6);
  });

  test('preserves an existing thread archive timestamp on rearchive', async () => {
    const h = setupArchiveCascade();
    h.issues.seed(issueRecord({ id: 'root' }));
    h.threads.seed(memoryThread({ id: 'thread-1', issueId: 'root', archivedAt: OLD }));

    await h.setIssueArchive.execute({ orgId: ORG, issueId: 'root', archived: true });

    expect(h.threads.rows.get('thread-1')?.archivedAt).toBe(OLD);
    expect(h.published).toEqual([]);
  });

  test('does not loop on cyclic parent hierarchies', async () => {
    const h = setupArchiveCascade();
    h.issues.seed(issueRecord({ id: 'a', parentIssueId: 'b' }));
    h.issues.seed(issueRecord({ id: 'b', parentIssueId: 'a' }));

    await h.setIssueArchive.execute({ orgId: ORG, issueId: 'a', archived: true });

    expect(h.issues.rows.get('a')?.archivedAt).not.toBeNull();
    expect(h.issues.rows.get('b')?.archivedAt).not.toBeNull();
    expect(h.issueEvents()).toHaveLength(2);
  });
});
