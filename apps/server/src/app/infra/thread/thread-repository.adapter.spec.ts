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

  test('listByOrg excludes other org rows and orders by updated_at ascending', () => {
    const repo = h.adapter;
    repo.insert(h.baseThread('thread-b', { updatedAt: '2026-01-02T00:00:00.000Z' }));
    repo.insert(h.baseThread('thread-a'));
    h.seedThreadRow('thread-wrong', ORG_2);

    expect(repo.listByOrg(ORG_1).map((thread) => thread.id)).toEqual(['thread-a', 'thread-b']);
    expect(repo.listByOrg(ORG_1).every((thread) => thread.orgId === ORG_1)).toBe(true);
    expect(repo.findById(ORG_1, 'thread-wrong')).toBeUndefined();
    expect(() => repo.patch(ORG_1, 'thread-wrong', { title: 'nope' })).toThrow(
      ThreadNotFoundException,
    );
    expect(() => repo.delete(ORG_1, 'thread-wrong')).not.toThrow();
    expect(h.rawThread('thread-wrong')?.orgId).toBe(ORG_2);
  });

  test('insert relies on database defaults and maps foreign key failures', () => {
    const repo = h.adapter;
    const record = repo.insert(h.baseThread('thread-default'));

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
    expect(() =>
      repo.insert(h.baseThread('thread-bad-agent', { autoReplyAgentId: 'missing-agent' })),
    ).toThrow(ThreadValidationException);
    expect(() =>
      repo.insert(h.baseThread('thread-bad-issue', { issueId: 'missing-issue' })),
    ).toThrow(ThreadValidationException);
  });

  test('patch writes and returns every ThreadPatch key', () => {
    h.seedAgent(AGENT_A, 'alpha');
    h.seedIssue();
    const repo = h.adapter;
    repo.insert(h.baseThread('thread-patch'));
    const patch = (value: ThreadPatch) => repo.patch(ORG_1, 'thread-patch', value);

    expect(patch({ title: 'renamed' }).title).toBe('renamed');
    expect(patch({ kind: 'group' }).kind).toBe('group');
    expect(patch({ autoReplyAgentId: AGENT_A }).autoReplyAgentId).toBe(AGENT_A);
    expect(patch({ policy: { version: 2, historyMode: 'last', historyLast: 5 } }).policy).toEqual({
      version: 2,
      historyMode: 'last',
      historyLast: 5,
    });
    expect(patch({ metadata: { a: 1 } }).metadata).toEqual({ a: 1 });
    expect(patch({ issueId: ISSUE_ID }).issueId).toBe(ISSUE_ID);
    expect(patch({ runProfileId: 'profile-1' }).runProfileId).toBe('profile-1');
    expect(patch({ runDirectory: '/legacy/run' }).runDirectory).toBe('/legacy/run');

    const workspaceRef: WorkspaceRef = { kind: 'folder', path: '/work/folder' };
    const workspace = patch({ workspaceRef });
    expect(workspace.workspaceRef).toEqual(workspaceRef);
    expect(workspace.runDirectory).toBe('/work/folder');

    const lastReadAt = '2026-02-01T00:00:00.000Z';
    expect(patch({ lastReadAt }).lastReadAt).toBe(lastReadAt);
    expect(repo.findById(ORG_1, 'thread-patch')).toMatchObject({
      title: 'renamed',
      kind: 'group',
      autoReplyAgentId: AGENT_A,
      issueId: ISSUE_ID,
      runProfileId: 'profile-1',
      runDirectory: '/work/folder',
      lastReadAt,
    });
  });

  test('workspaceRef projects run_directory and null clears only workspace_ref', () => {
    h.seedSource(SOURCE_ID, '/srv/sources/api');
    const repo = h.adapter;
    const inserted = repo.insert(h.baseThread('thread-ws', { runDirectory: '/legacy/dir' }));
    expect(inserted.workspaceRef).toEqual({ kind: 'folder', path: '/legacy/dir' });

    const projected = repo.patch(ORG_1, 'thread-ws', {
      workspaceRef: { kind: 'source', sourceId: SOURCE_ID, subpath: 'apps' },
    });
    expect(projected).toMatchObject({
      runDirectory: '/srv/sources/api/apps',
      workspaceRef: { kind: 'source', sourceId: SOURCE_ID, subpath: 'apps' },
    });

    const cleared = repo.patch(ORG_1, 'thread-ws', { workspaceRef: null });
    expect(h.rawThread('thread-ws')).toMatchObject({
      workspaceRef: null,
      runDirectory: '/srv/sources/api/apps',
    });
    expect(cleared.workspaceRef).toEqual({
      kind: 'source',
      sourceId: SOURCE_ID,
      subpath: 'apps',
    });

    const set = repo.setWorkspaceRef(ORG_1, 'thread-ws', { kind: 'folder', path: '/work/folder' });
    expect(set.runDirectory).toBe('/work/folder');
    const clearedSet = repo.setWorkspaceRef(ORG_1, 'thread-ws', null);
    expect(h.rawThread('thread-ws')).toMatchObject({
      workspaceRef: null,
      runDirectory: '/work/folder',
    });
    expect(clearedSet.workspaceRef).toEqual({ kind: 'folder', path: '/work/folder' });
    expect(() => repo.patch(ORG_1, 'missing', { title: 'x' })).toThrow(ThreadNotFoundException);
    expect(() => repo.setWorkspaceRef(ORG_1, 'missing', null)).toThrow(ThreadNotFoundException);
  });

  test('markRead keeps the later timestamp; touch and delete ignore missing rows', () => {
    const repo = h.adapter;
    const created = repo.insert(
      h.baseThread('thread-read', {
        updatedAt: '2026-01-02T00:00:00.000Z',
        lastReadAt: '2026-01-02T00:00:00.000Z',
      }),
    );

    expect(repo.markRead(ORG_1, 'thread-read', '2025-01-01T00:00:00.000Z').lastReadAt).toBe(
      '2026-01-02T00:00:00.000Z',
    );
    expect(repo.markRead(ORG_1, 'thread-read', '2027-01-01T00:00:00.000Z').lastReadAt).toBe(
      '2027-01-01T00:00:00.000Z',
    );
    expect(() => repo.markRead(ORG_1, 'missing', '2027-01-01T00:00:00.000Z')).toThrow(
      ThreadNotFoundException,
    );

    repo.touch(ORG_1, 'thread-read');
    expect(repo.findById(ORG_1, 'thread-read')?.updatedAt).not.toBe(created.updatedAt);
    expect(() => repo.touch(ORG_1, 'missing')).not.toThrow();
    expect(() => repo.delete(ORG_1, 'missing')).not.toThrow();
  });

  test('deleting a thread cascades owned rows but leaves plans and pending placements', () => {
    h.seedAgent(AGENT_A, 'alpha');
    h.adapter.insert(h.baseThread('thread-cascade'));
    h.seedCascadeRows('thread-cascade');
    const cascaded = [
      'runs',
      'run_events',
      'thread_agents',
      'attachments',
      'thread_message_queue',
      'thread_log_deletions',
      'compaction_requests',
      'thread_participants',
    ];
    for (const table of cascaded) {
      expect(h.countRows(table)).toBe(1);
    }

    h.adapter.delete(ORG_1, 'thread-cascade');

    for (const table of cascaded) {
      expect(h.countRows(table)).toBe(0);
    }
    expect(h.countRows('thread_plans')).toBe(1);
    expect(h.countRows('pending_placements')).toBe(1);
  });

  test('active run discovery sees only active root runs, newest first', () => {
    h.seedThreadWithRun('thread-queued', 'queued', '2026-01-01T00:00:01.000Z');
    h.seedThreadWithRun('thread-running', 'running', '2026-01-01T00:00:02.000Z');
    h.seedThreadWithRun('thread-needs', 'needs_input', '2026-01-01T00:00:03.000Z');
    h.seedThreadWithRun('thread-waiting', 'waiting', '2026-01-01T00:00:04.000Z', {
      leaseExpiresAt: 1_800_000_000_000,
      startedByUserId: 'user-1',
      via: 'agent',
      onNodeId: 'node-1',
    });
    h.seedThreadWithRun('thread-terminal', 'completed', '2026-01-01T00:00:05.000Z');
    h.seedThreadWithRun('thread-child-only', 'running', '2026-01-01T00:00:06.000Z', {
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

    const runs = h.adapter.listActiveRuns(ORG_1);
    expect(runs.map((run) => run.runId)).toEqual([
      'run-thread-waiting',
      'run-thread-needs',
      'run-thread-running',
      'run-thread-queued',
    ]);
    expect(runs.map((run) => run.status)).toEqual(['waiting', 'needs_input', 'running', 'queued']);
    expect(runs.some((run) => run.threadId === 'thread-wrong')).toBe(false);
    expect(h.adapter.findActiveRun(ORG_1, 'thread-running')?.runId).toBe('run-thread-running');
    expect(h.adapter.findActiveRun(ORG_1, 'thread-terminal')).toBeUndefined();
    expect(h.adapter.findActiveRun(ORG_1, 'thread-wrong')).toBeUndefined();

    expect(h.adapter.threadHasRuns(ORG_1, 'thread-child-only')).toBe(true);
    expect(h.adapter.threadHasRuns(ORG_1, 'thread-wrong')).toBe(false);
    const threadIds = h.adapter.threadIdsWithRuns(ORG_1);
    expect(threadIds.has('thread-child-only')).toBe(true);
    expect(threadIds.has('thread-terminal')).toBe(true);
    expect(threadIds.has('thread-wrong')).toBe(false);
  });

  test('findByIssueAndAgent joins membership without filtering thread kind', () => {
    h.seedAgent(AGENT_A, 'alpha');
    h.seedAgent(AGENT_B, 'beta');
    h.seedIssue();
    const repo = h.adapter;
    repo.insert(h.baseThread('thread-issue', { kind: 'issue', issueId: ISSUE_ID }));
    repo.insert(h.baseThread('thread-group', { kind: 'group', issueId: ISSUE_ID }));
    repo.insert(h.baseThread('thread-plain', { kind: 'issue', issueId: ISSUE_ID }));
    h.seedMemberships(AGENT_A, ['thread-issue']);
    h.seedMemberships(AGENT_B, ['thread-group']);

    expect(repo.findByIssueAndAgent(ORG_1, ISSUE_ID, AGENT_A)?.id).toBe('thread-issue');
    expect(repo.findByIssueAndAgent(ORG_1, ISSUE_ID, AGENT_B)?.id).toBe('thread-group');
    expect(repo.findByIssueAndAgent(ORG_1, ISSUE_ID, 'non-member')).toBeUndefined();
  });

  test('deleteByAgent skips group threads', () => {
    h.seedAgent(AGENT_A, 'alpha');
    h.seedIssue();
    const repo = h.adapter;
    repo.insert(h.baseThread('thread-group', { kind: 'group' }));
    repo.insert(h.baseThread('thread-chat'));
    repo.insert(h.baseThread('thread-issue', { kind: 'issue', issueId: ISSUE_ID }));
    repo.insert(h.baseThread('thread-other'));
    h.seedMemberships(AGENT_A, ['thread-group', 'thread-chat', 'thread-issue']);

    repo.deleteByAgent(ORG_1, AGENT_A);

    expect(repo.findById(ORG_1, 'thread-group')?.id).toBe('thread-group');
    expect(repo.findById(ORG_1, 'thread-chat')).toBeUndefined();
    expect(repo.findById(ORG_1, 'thread-issue')).toBeUndefined();
    expect(repo.findById(ORG_1, 'thread-other')?.id).toBe('thread-other');
  });
});
