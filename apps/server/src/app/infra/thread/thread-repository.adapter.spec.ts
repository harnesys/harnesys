import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WorkspaceRef } from '@harnesys/contracts';
import {
  ThreadNotFoundException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import type { ThreadPatch } from '../../domain/thread/thread.ts';
import {
  AGENT_A,
  AGENT_B,
  createThreadRepoHarness,
  ISSUE_ID,
  ORG_1,
  ORG_2,
  SOURCE_ID,
  type ThreadRepoHarness,
} from './thread-repository.fixture.ts';

describe('ThreadRepositoryAdapter', () => {
  let home: string;
  let h: ThreadRepoHarness;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-thread-repo-'));
    h = createThreadRepoHarness(home);
  });

  afterEach(() => {
    h.dispose();
    rmSync(home, { recursive: true, force: true });
  });

  test('listByOrg excludes other org rows and orders by updated_at ascending', async () => {
    const repo = h.adapter;
    await repo.insert(h.baseThread('thread-b', { updatedAt: '2026-01-02T00:00:00.000Z' }));
    await repo.insert(h.baseThread('thread-a'));
    h.seedThreadRow('thread-wrong', ORG_2);

    expect((await repo.listByOrg(ORG_1)).map((thread) => thread.id)).toEqual([
      'thread-a',
      'thread-b',
    ]);
    expect((await repo.listByOrg(ORG_1)).every((thread) => thread.orgId === ORG_1)).toBe(true);
    expect(await repo.findById(ORG_1, 'thread-wrong')).toBeUndefined();
    await expect(repo.patch(ORG_1, 'thread-wrong', { title: 'nope' })).rejects.toThrow(
      ThreadNotFoundException,
    );
    await expect(repo.delete(ORG_1, 'thread-wrong')).resolves.toBeUndefined();
    expect(h.rawThread('thread-wrong')?.orgId).toBe(ORG_2);
  });

  test('insert relies on database defaults and maps foreign key failures', async () => {
    const repo = h.adapter;
    const record = await repo.insert(h.baseThread('thread-default'));

    expect(record).toMatchObject({
      autoReplyAgentId: null,
      lastThreadSeq: 0,
      conversationCount: 0,
      issueId: null,
      workspaceRef: null,
    });
    expect(record.policy).toEqual({ version: 2 });
    expect(h.rawThread('thread-default')).toMatchObject({
      policy: '{"version":1}',
      lastThreadSeq: 0,
      conversationCount: 0,
    });
    await expect(
      repo.insert(h.baseThread('thread-bad-agent', { autoReplyAgentId: 'missing-agent' })),
    ).rejects.toThrow(ThreadValidationException);
    await expect(
      repo.insert(h.baseThread('thread-bad-issue', { issueId: 'missing-issue' })),
    ).rejects.toThrow(ThreadValidationException);
  });

  test('patch writes and returns every ThreadPatch key', async () => {
    h.seedAgent(AGENT_A, 'alpha');
    h.seedIssue();
    const repo = h.adapter;
    await repo.insert(h.baseThread('thread-patch'));
    const patch = (value: ThreadPatch) => repo.patch(ORG_1, 'thread-patch', value);

    expect((await patch({ title: 'renamed' })).title).toBe('renamed');
    expect((await patch({ kind: 'group' })).kind).toBe('group');
    expect((await patch({ autoReplyAgentId: AGENT_A })).autoReplyAgentId).toBe(AGENT_A);
    expect(
      (await patch({ policy: { version: 2, historyMode: 'last', historyLast: 5 } })).policy,
    ).toEqual({
      version: 2,
      historyMode: 'last',
      historyLast: 5,
    });
    expect((await patch({ metadata: { a: 1 } })).metadata).toEqual({ a: 1 });
    expect((await patch({ issueId: ISSUE_ID })).issueId).toBe(ISSUE_ID);
    expect((await patch({ runProfileId: 'profile-1' })).runProfileId).toBe('profile-1');

    const workspaceRef: WorkspaceRef = { kind: 'folder', path: '/work/folder' };
    const workspace = await patch({ workspaceRef });
    expect(workspace.workspaceRef).toEqual(workspaceRef);

    expect((await patch({ visibility: 'members' })).visibility).toBe('members');
    const archivedAt = '2026-02-01T00:00:00.000Z';
    expect((await patch({ archivedAt })).archivedAt).toBe(archivedAt);
    expect((await patch({ archivedAt: null })).archivedAt).toBeNull();
    expect(await repo.findById(ORG_1, 'thread-patch')).toMatchObject({
      title: 'renamed',
      kind: 'group',
      visibility: 'members',
      autoReplyAgentId: AGENT_A,
      issueId: ISSUE_ID,
      runProfileId: 'profile-1',
      archivedAt: null,
    });
  });

  test('workspaceRef round-trips through insert, patch and setWorkspaceRef', async () => {
    h.seedSource(SOURCE_ID, '/srv/sources/api');
    const repo = h.adapter;
    const inserted = await repo.insert(
      h.baseThread('thread-ws', { workspaceRef: { kind: 'folder', path: '/legacy/dir' } }),
    );
    expect(inserted.workspaceRef).toEqual({ kind: 'folder', path: '/legacy/dir' });

    const projected = await repo.patch(ORG_1, 'thread-ws', {
      workspaceRef: { kind: 'source', sourceId: SOURCE_ID, subpath: 'apps' },
    });
    expect(projected.workspaceRef).toEqual({
      kind: 'source',
      sourceId: SOURCE_ID,
      subpath: 'apps',
    });

    const cleared = await repo.patch(ORG_1, 'thread-ws', { workspaceRef: null });
    expect(h.rawThread('thread-ws')).toMatchObject({ workspaceRef: null });
    expect(cleared.workspaceRef).toBeNull();

    const set = await repo.setWorkspaceRef(ORG_1, 'thread-ws', {
      kind: 'folder',
      path: '/work/folder',
    });
    expect(set.workspaceRef).toEqual({ kind: 'folder', path: '/work/folder' });
    const clearedSet = await repo.setWorkspaceRef(ORG_1, 'thread-ws', null);
    expect(h.rawThread('thread-ws')).toMatchObject({ workspaceRef: null });
    expect(clearedSet.workspaceRef).toBeNull();
    await expect(repo.patch(ORG_1, 'missing', { title: 'x' })).rejects.toThrow(
      ThreadNotFoundException,
    );
    await expect(repo.setWorkspaceRef(ORG_1, 'missing', null)).rejects.toThrow(
      ThreadNotFoundException,
    );
  });

  test('touch and delete ignore missing rows', async () => {
    const repo = h.adapter;
    const created = await repo.insert(
      h.baseThread('thread-read', {
        updatedAt: '2026-01-02T00:00:00.000Z',
      }),
    );

    await repo.touch(ORG_1, 'thread-read');
    expect((await repo.findById(ORG_1, 'thread-read'))?.updatedAt).not.toBe(created.updatedAt);
    await expect(repo.touch(ORG_1, 'missing')).resolves.toBeUndefined();
    await expect(repo.delete(ORG_1, 'missing')).resolves.toBeUndefined();
  });

  test('deleting a thread cascades owned rows but leaves plans and pending placements', async () => {
    h.seedAgent(AGENT_A, 'alpha');
    await h.adapter.insert(h.baseThread('thread-cascade'));
    h.seedCascadeRows('thread-cascade');
    const cascaded = [
      'runs',
      'run_events',
      'thread_members',
      'attachments',
      'thread_message_queue',
      'thread_log_deletions',
      'compaction_requests',
      'thread_participants',
    ];
    for (const table of cascaded) {
      expect(h.countRows(table)).toBe(1);
    }

    await h.adapter.delete(ORG_1, 'thread-cascade');

    for (const table of cascaded) {
      expect(h.countRows(table)).toBe(0);
    }
    expect(h.countRows('thread_plans')).toBe(1);
    expect(h.countRows('pending_placements')).toBe(1);
  });

  test('active run discovery sees only active root runs, newest first', async () => {
    await h.seedThreadWithRun('thread-queued', 'queued', '2026-01-01T00:00:01.000Z');
    await h.seedThreadWithRun('thread-running', 'running', '2026-01-01T00:00:02.000Z');
    await h.seedThreadWithRun('thread-needs', 'needs_input', '2026-01-01T00:00:03.000Z');
    await h.seedThreadWithRun('thread-waiting', 'waiting', '2026-01-01T00:00:04.000Z', {
      leaseExpiresAt: 1_800_000_000_000,
      startedByUserId: 'user-1',
      via: 'agent',
      onNodeId: 'node-1',
    });
    await h.seedThreadWithRun('thread-terminal', 'completed', '2026-01-01T00:00:05.000Z');
    await h.seedThreadWithRun('thread-child-only', 'running', '2026-01-01T00:00:06.000Z', {
      parentRunId: 'run-parent',
    });
    h.seedRun({
      runId: 'run-thread-running-child',
      threadId: 'thread-running',
      status: 'running',
      createdAt: '2026-01-01T00:00:07.000Z',
      parentRunId: 'run-parent',
    });
    h.seedThreadRow('thread-wrong', ORG_2);
    h.seedRun({
      runId: 'run-thread-wrong',
      threadId: 'thread-wrong',
      status: 'running',
      createdAt: '2026-01-01T00:00:08.000Z',
    });

    const runs = await h.adapter.listActiveRuns(ORG_1);
    expect(runs.map((run) => run.runId)).toEqual([
      'run-thread-waiting',
      'run-thread-needs',
      'run-thread-running',
      'run-thread-queued',
    ]);
    expect(runs.map((run) => run.status)).toEqual(['waiting', 'needs_input', 'running', 'queued']);
    expect(runs.some((run) => run.threadId === 'thread-wrong')).toBe(false);
    expect((await h.adapter.findActiveRun(ORG_1, 'thread-running'))?.runId).toBe(
      'run-thread-running',
    );
    expect(await h.adapter.findActiveRun(ORG_1, 'thread-terminal')).toBeUndefined();
    expect(await h.adapter.findActiveRun(ORG_1, 'thread-wrong')).toBeUndefined();

    expect(await h.adapter.threadHasRuns(ORG_1, 'thread-child-only')).toBe(true);
    expect(await h.adapter.threadHasRuns(ORG_1, 'thread-wrong')).toBe(false);
    const threadIds = await h.adapter.threadIdsWithRuns(ORG_1);
    expect(threadIds.has('thread-child-only')).toBe(true);
    expect(threadIds.has('thread-terminal')).toBe(true);
    expect(threadIds.has('thread-wrong')).toBe(false);
  });

  test('finds a direct thread by dm key and keeps the key unique per org', async () => {
    const repo = h.adapter;
    const first = await repo.insert(
      h.baseThread('thread-dm', {
        kind: 'direct',
        visibility: 'members',
        dmKey: 'actor-a:actor-b',
      }),
    );
    expect(first.dmKey).toBe('actor-a:actor-b');
    expect((await repo.findByDmKey(ORG_1, 'actor-a:actor-b'))?.id).toBe('thread-dm');
    await expect(
      repo.insert(
        h.baseThread('thread-dm-copy', {
          kind: 'direct',
          visibility: 'members',
          dmKey: 'actor-a:actor-b',
        }),
      ),
    ).rejects.toThrow();
  });

  test('multiple chats with one agent coexist and the latest one is reusable', async () => {
    h.seedAgent(AGENT_A, 'alpha');
    h.seedUserActor('user-1', 'Ada');
    const repo = h.adapter;
    for (const [id, updatedAt] of [
      ['chat-old', '2026-01-02T00:00:00.000Z'],
      ['chat-new', '2026-01-03T00:00:00.000Z'],
    ] as const) {
      await repo.insert(
        h.baseThread(id, {
          kind: 'chat',
          visibility: 'members',
          updatedAt,
        }),
      );
      h.seedMember(id, `actor-${AGENT_A}`, 'member');
      h.seedMember(id, 'user-1', 'owner');
    }
    expect((await repo.findLatestChatWithAgent(ORG_1, 'user-1', AGENT_A))?.id).toBe('chat-new');
    expect((await repo.listByOrg(ORG_1)).filter((row) => row.kind === 'chat')).toHaveLength(2);
    const archivedAt = '2026-01-04T00:00:00.000Z';
    await repo.patch(ORG_1, 'chat-new', { archivedAt });
    expect((await repo.findLatestChatWithAgent(ORG_1, 'user-1', AGENT_A))?.id).toBe('chat-old');
    await repo.patch(ORG_1, 'chat-old', { archivedAt });
    expect(await repo.findLatestChatWithAgent(ORG_1, 'user-1', AGENT_A)).toBeUndefined();
  });

  test('findByIssueAndAgent joins membership without filtering thread kind', async () => {
    h.seedAgent(AGENT_A, 'alpha');
    h.seedAgent(AGENT_B, 'beta');
    h.seedIssue();
    const repo = h.adapter;
    await repo.insert(h.baseThread('thread-issue', { kind: 'issue', issueId: ISSUE_ID }));
    await repo.insert(h.baseThread('thread-group', { kind: 'group', issueId: ISSUE_ID }));
    await repo.insert(h.baseThread('thread-plain', { kind: 'issue', issueId: ISSUE_ID }));
    h.seedMemberships(AGENT_A, ['thread-issue']);
    h.seedMemberships(AGENT_B, ['thread-group']);

    expect((await repo.findByIssueAndAgent(ORG_1, ISSUE_ID, AGENT_A))?.id).toBe('thread-issue');
    expect((await repo.findByIssueAndAgent(ORG_1, ISSUE_ID, AGENT_B))?.id).toBe('thread-group');
    expect(await repo.findByIssueAndAgent(ORG_1, ISSUE_ID, 'non-member')).toBeUndefined();
  });

  test('deleteByAgent skips group threads', async () => {
    h.seedAgent(AGENT_A, 'alpha');
    h.seedIssue();
    const repo = h.adapter;
    await repo.insert(h.baseThread('thread-group', { kind: 'group' }));
    await repo.insert(h.baseThread('thread-chat'));
    await repo.insert(h.baseThread('thread-issue', { kind: 'issue', issueId: ISSUE_ID }));
    await repo.insert(h.baseThread('thread-other'));
    h.seedMemberships(AGENT_A, ['thread-group', 'thread-chat', 'thread-issue']);

    await repo.deleteByAgent(ORG_1, AGENT_A);

    expect((await repo.findById(ORG_1, 'thread-group'))?.id).toBe('thread-group');
    expect(await repo.findById(ORG_1, 'thread-chat')).toBeUndefined();
    expect(await repo.findById(ORG_1, 'thread-issue')).toBeUndefined();
    expect((await repo.findById(ORG_1, 'thread-other'))?.id).toBe('thread-other');
  });
});
