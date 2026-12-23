import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  createWorkspaceResolverHarness,
  ISSUE_ID,
  issueRecord,
  LOCAL_HOST_ID,
  ORG_ID,
  REMOTE_HOST_ID,
  runRecord,
  SOURCE_ID,
  THREAD_ID,
  threadRecord,
  WORKTREE_ID,
  type WorkspaceResolverHarness,
  worktreeRow,
} from './workflow-workspace.test-fixtures.ts';

let h: WorkspaceResolverHarness;

beforeEach(() => {
  h = createWorkspaceResolverHarness();
});

afterEach(() => {
  h.cleanup();
});

describe('WorkflowWorkspaceResolverAdapter agent workspaces', () => {
  test('resolves issue workspaces from bound worktrees, branch worktrees or the issue source', async () => {
    h.fakes.issues.findById = async () => issueRecord();
    h.fakes.worktrees.listForIssue = async () => [worktreeRow()];
    const bound = await h.resolver.resolveAgentWorkspace({
      orgId: ORG_ID,
      run: runRecord({ originRef: { issueId: ISSUE_ID } }),
      workspace: { kind: 'issue' },
    });
    expect(bound).toEqual({
      ok: true,
      workspaceRef: { kind: 'worktree', sourceId: SOURCE_ID, worktreeId: WORKTREE_ID },
    });

    h.fakes.issues.findById = async () =>
      issueRecord({ workspaceSubpath: 'packages/app', branch: 'feature/test' });
    h.fakes.worktrees.listForIssue = async () => [];
    h.fakes.worktrees.listForSource = async () => [
      worktreeRow({ id: WORKTREE_ID, branch: 'feature/test' }),
    ];
    const branchBound = await h.resolver.resolveAgentWorkspace({
      orgId: ORG_ID,
      run: runRecord({ originRef: { issueId: ISSUE_ID } }),
      workspace: { kind: 'issue' },
    });
    expect(branchBound).toEqual({
      ok: true,
      workspaceRef: {
        kind: 'worktree',
        sourceId: SOURCE_ID,
        worktreeId: WORKTREE_ID,
        subpath: 'packages/app',
      },
    });

    h.fakes.issues.findById = async () => issueRecord({ branch: 'other' });
    const sourceOnly = await h.resolver.resolveAgentWorkspace({
      orgId: ORG_ID,
      run: runRecord({ originRef: { issueId: ISSUE_ID } }),
      workspace: { kind: 'issue' },
    });
    expect(sourceOnly).toEqual({
      ok: true,
      workspaceRef: { kind: 'source', sourceId: SOURCE_ID },
    });
  });

  test('returns typed workspace_unavailable for missing issue or invalid explicit refs', async () => {
    const missingIssue = await h.resolver.resolveAgentWorkspace({
      orgId: ORG_ID,
      run: runRecord(),
      workspace: { kind: 'issue' },
    });
    expect(missingIssue).toMatchObject({
      ok: false,
      message: expect.stringContaining('issue workspace requires'),
      details: { code: 'workspace_unavailable' },
    });

    h.fakes.issues.findById = async () => undefined;
    const notFound = await h.resolver.resolveAgentWorkspace({
      orgId: ORG_ID,
      run: runRecord({ originRef: { issueId: ISSUE_ID } }),
      workspace: { kind: 'issue' },
    });
    expect(notFound).toMatchObject({
      ok: false,
      details: { code: 'workspace_unavailable', issueId: ISSUE_ID },
    });

    h.fakes.threadWorkspace.resolveRef = async () => {
      throw new Error('workspace worktree not found: missing');
    };
    const invalid = await h.resolver.resolveAgentWorkspace({
      orgId: ORG_ID,
      run: runRecord(),
      workspace: { kind: 'worktree', sourceId: SOURCE_ID, worktreeId: 'missing' },
    });
    expect(invalid).toMatchObject({
      ok: false,
      message: 'workspace worktree not found: missing',
      details: { code: 'workspace_unavailable' },
    });
  });

  test('resolves inherit/thread from the origin thread and worktree-per-item from item context', async () => {
    const noThread = await h.resolver.resolveAgentWorkspace({
      orgId: ORG_ID,
      run: runRecord(),
      workspace: { kind: 'inherit' },
    });
    expect(noThread).toEqual({
      ok: true,
      workspaceRef: { kind: 'source', sourceId: SOURCE_ID },
    });

    h.fakes.threads.findById = async () =>
      threadRecord({ kind: 'worktree', sourceId: SOURCE_ID, worktreeId: WORKTREE_ID });
    const fromThread = await h.resolver.resolveAgentWorkspace({
      orgId: ORG_ID,
      run: runRecord({ originRef: { threadId: THREAD_ID } }),
      workspace: { kind: 'thread' },
    });
    expect(fromThread).toEqual({
      ok: true,
      workspaceRef: { kind: 'worktree', sourceId: SOURCE_ID, worktreeId: WORKTREE_ID },
    });

    const missingItem = await h.resolver.resolveAgentWorkspace({
      orgId: ORG_ID,
      run: runRecord(),
      workspace: { kind: 'worktree-per-item' },
    });
    expect(missingItem).toMatchObject({ ok: false, details: { code: 'workspace_unavailable' } });
    const withItem = await h.resolver.resolveAgentWorkspace({
      orgId: ORG_ID,
      run: runRecord(),
      workspace: { kind: 'worktree-per-item' },
      itemWorktree: {
        sourceId: SOURCE_ID,
        worktreeId: WORKTREE_ID,
        branch: 'feature/item',
        path: '/tmp/item',
        policy: 'keep',
      },
    });
    expect(withItem).toEqual({
      ok: true,
      workspaceRef: { kind: 'worktree', sourceId: SOURCE_ID, worktreeId: WORKTREE_ID },
    });
  });
});

describe('WorkflowWorkspaceResolverAdapter script placement', () => {
  test('places local and remote folder workspaces and rejects missing ones', async () => {
    const notYet = await h.resolver.resolvePlacement({
      orgId: ORG_ID,
      runId: 'run-1',
      workspace: { kind: 'folder', path: h.folderDir },
      cwd: 'sub',
    });
    expect(notYet).toMatchObject({
      kind: 'unavailable',
      details: { code: 'cwd_not_found' },
    });
    mkdirSync(join(h.folderDir, 'sub'));
    const local = await h.resolver.resolvePlacement({
      orgId: ORG_ID,
      runId: 'run-1',
      workspace: { kind: 'folder', path: h.folderDir },
      cwd: 'sub',
    });
    expect(local).toEqual({ kind: 'local', cwd: join(h.folderDir, 'sub') });
    const traversal = await h.resolver.resolvePlacement({
      orgId: ORG_ID,
      runId: 'run-1',
      workspace: { kind: 'folder', path: h.folderDir },
      cwd: '../../..',
    });
    expect(traversal).toMatchObject({
      kind: 'unavailable',
      details: { code: 'cwd_outside_workspace' },
    });
    const absolute = await h.resolver.resolvePlacement({
      orgId: ORG_ID,
      runId: 'run-1',
      workspace: { kind: 'folder', path: h.folderDir },
      cwd: '/tmp',
    });
    expect(absolute).toMatchObject({
      kind: 'unavailable',
      details: { code: 'cwd_outside_workspace' },
    });

    const missing = await h.resolver.resolvePlacement({
      orgId: ORG_ID,
      runId: 'run-1',
      workspace: { kind: 'folder', path: join(h.folderDir, 'nope') },
    });
    expect(missing).toMatchObject({
      kind: 'unavailable',
      details: { code: 'workspace_unavailable' },
    });

    const remote = await h.resolver.resolvePlacement({
      orgId: ORG_ID,
      runId: 'run-1',
      workspace: { kind: 'folder', path: '/srv/repo', hostId: REMOTE_HOST_ID },
      cwd: 'pkg',
    });
    expect(remote).toEqual({ kind: 'remote', nodeId: REMOTE_HOST_ID, cwd: '/srv/repo/pkg' });

    h.fakes.nodes.findById = async () => null;
    const missingNode = await h.resolver.resolvePlacement({
      orgId: ORG_ID,
      runId: 'run-1',
      workspace: { kind: 'folder', path: '/srv/repo', hostId: REMOTE_HOST_ID },
    });
    expect(missingNode).toMatchObject({
      kind: 'unavailable',
      details: { code: 'workspace_unavailable', hostId: REMOTE_HOST_ID },
    });
  });

  test('places source, worktree and issue workspaces through source location resolution', async () => {
    mkdirSync(join(h.sourceRoot, 'pkg'));
    const source = await h.resolver.resolvePlacement({
      orgId: ORG_ID,
      runId: 'run-1',
      workspace: { kind: 'source', sourceId: SOURCE_ID, subpath: 'pkg' },
    });
    expect(source).toEqual({ kind: 'local', cwd: join(h.sourceRoot, 'pkg') });

    const missingSubpath = await h.resolver.resolvePlacement({
      orgId: ORG_ID,
      runId: 'run-1',
      workspace: { kind: 'source', sourceId: SOURCE_ID, subpath: 'absent' },
    });
    expect(missingSubpath).toMatchObject({
      kind: 'unavailable',
      details: { code: 'workspace_unavailable' },
    });

    const worktree = await h.resolver.resolvePlacement({
      orgId: ORG_ID,
      runId: 'run-1',
      workspace: { kind: 'worktree', sourceId: SOURCE_ID, worktreeId: WORKTREE_ID },
    });
    expect(worktree).toEqual({ kind: 'local', cwd: h.sourceRoot });

    h.fakes.worktrees.findById = async () => worktreeRow({ state: 'creating' });
    const notReady = await h.resolver.resolvePlacement({
      orgId: ORG_ID,
      runId: 'run-1',
      workspace: { kind: 'worktree', sourceId: SOURCE_ID, worktreeId: WORKTREE_ID },
    });
    expect(notReady).toMatchObject({
      kind: 'unavailable',
      details: { code: 'workspace_unavailable' },
    });

    h.fakes.worktrees.findById = async () => worktreeRow();
    h.fakes.issues.findById = async (_orgId, issueId) =>
      issueId === ISSUE_ID ? issueRecord() : undefined;
    h.fakes.worktrees.listForIssue = async () => [worktreeRow()];
    const issue = await h.resolver.resolvePlacement({
      orgId: ORG_ID,
      runId: 'run-1',
      issueId: ISSUE_ID,
      workspace: { kind: 'issue' },
    });
    expect(issue).toEqual({ kind: 'local', cwd: h.sourceRoot });

    const missingIssue = await h.resolver.resolvePlacement({
      orgId: ORG_ID,
      runId: 'run-1',
      issueId: 'missing',
      workspace: { kind: 'issue' },
    });
    expect(missingIssue).toMatchObject({
      kind: 'unavailable',
      details: { code: 'workspace_unavailable' },
    });
  });

  test('places inherit/thread workspaces and rejects unresolved worktree-per-item', async () => {
    const fallback = await h.resolver.resolvePlacement({
      orgId: ORG_ID,
      runId: 'run-1',
      workspace: { kind: 'inherit' },
    });
    expect(fallback).toEqual({ kind: 'local', cwd: h.sourceRoot });

    const run = runRecord({ originRef: { threadId: THREAD_ID } });
    h.fakes.runs.find = async () => run;
    h.fakes.threads.findById = async () => threadRecord({ kind: 'folder', path: h.folderDir });
    const threadFolder = await h.resolver.resolvePlacement({
      orgId: ORG_ID,
      runId: run.id,
      workspace: { kind: 'thread' },
    });
    expect(threadFolder).toEqual({ kind: 'local', cwd: h.folderDir });

    h.fakes.threadWorkspace.resolveRef = async (_orgId, ref) => {
      if (ref?.kind === 'folder' && ref.hostId === REMOTE_HOST_ID) {
        return ref;
      }
      return ref;
    };
    const unresolved = await h.resolver.resolvePlacement({
      orgId: ORG_ID,
      runId: run.id,
      workspace: { kind: 'worktree-per-item' },
    });
    expect(unresolved).toMatchObject({
      kind: 'unavailable',
      details: { code: 'workspace_unavailable' },
    });

    const localOnly = await h.resolver.resolvePlacement({
      orgId: ORG_ID,
      runId: 'run-2',
      workspace: { kind: 'folder', path: h.folderDir, hostId: LOCAL_HOST_ID },
    });
    expect(localOnly).toEqual({ kind: 'local', cwd: h.folderDir });
  });
});
