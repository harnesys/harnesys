import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { WorkflowWorktreeResult } from '@harnesys/contracts';
import type { CreateRepositoryWorktreeInput } from '../../../application/source/create-repository-worktree.use-case.ts';
import {
  createWorkspaceResolverHarness,
  ISSUE_ID,
  LOCAL_HOST_ID,
  ORG_ID,
  SOURCE_ID,
  WORKTREE_ID,
  issueRecord,
  runRecord,
  sourceRecord,
  worktreeRow,
  type WorkspaceResolverHarness,
} from './workflow-workspace.test-fixtures.ts';

let h: WorkspaceResolverHarness;
let createdInputs: CreateRepositoryWorktreeInput[];
let deletedInputs: Array<{ orgId: string; sourceId: string; worktreeId: string }>;

beforeEach(() => {
  h = createWorkspaceResolverHarness();
  createdInputs = [];
  deletedInputs = [];
  h.fakes.createWorktree.execute = async (input: CreateRepositoryWorktreeInput) => {
    createdInputs.push(input);
    return {
      id: WORKTREE_ID,
      orgId: ORG_ID,
      sourceId: input.sourceId,
      hostId: input.hostId,
      branch: input.branch,
      path: `/tmp/worktrees/${input.branch.replaceAll('/', '-')}`,
      isPrimary: false,
      baseCommit: null,
      state: 'ready',
      activeRunId: null,
      operationId: input.operationId,
      issueId: input.issueId ?? null,
      lastErrorCode: null,
      dirty: false,
      unpushed: false,
      createdAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-01-02T03:04:05.000Z',
    };
  };
  h.fakes.deleteWorktree.execute = async (input: {
    orgId: string;
    sourceId: string;
    worktreeId: string;
  }) => {
    deletedInputs.push(input);
    return { worktreeId: input.worktreeId, operationId: 'op', result: 'removed' };
  };
});

afterEach(() => {
  h.cleanup();
});

function readyResult(overrides: Partial<WorkflowWorktreeResult> = {}): WorkflowWorktreeResult {
  return {
    sourceId: SOURCE_ID,
    worktreeId: WORKTREE_ID,
    branch: 'workflow/run/fan/item',
    path: '/tmp/worktree',
    policy: 'keep',
    ...overrides,
  };
}

describe('WorkflowWorkspaceResolverAdapter worktree-per-item', () => {
  test('creates a deterministic per-item worktree and can recover it by operation id', async () => {
    const run = runRecord();
    const outcome = await h.resolver.ensureItemWorktree({
      orgId: ORG_ID,
      run,
      itemPathKey: 'root/fan[0]',
      itemKey: 'item-a',
      itemIndex: 0,
      workspace: { kind: 'worktree-per-item' },
      item: { baseBranch: 'develop' },
      policy: 'cleanup-on-success',
    });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) {
      return;
    }
    expect(outcome.result).toMatchObject({
      sourceId: SOURCE_ID,
      worktreeId: WORKTREE_ID,
      path: '/tmp/worktrees/workflow-run1-fan-0-item-a',
      policy: 'cleanup-on-success',
    });
    expect(outcome.result.branch).toMatch(/^workflow\//);
    expect(createdInputs).toHaveLength(1);
    expect(createdInputs[0]).toMatchObject({
      orgId: ORG_ID,
      sourceId: SOURCE_ID,
      hostId: LOCAL_HOST_ID,
      createBranch: true,
      from: 'develop',
      issueId: null,
    });
    expect(createdInputs[0]?.operationId).toMatch(/^workflow-worktree:/);

    let requestedOperationId = '';
    h.fakes.worktrees.findByOperationId = async (_orgId, operationId) => {
      requestedOperationId = operationId;
      return worktreeRow({
        id: WORKTREE_ID,
        branch: outcome.result.branch,
        operationId,
        path: '/tmp/worktree',
      });
    };
    const found = await h.resolver.findItemWorktree({
      orgId: ORG_ID,
      runId: run.id,
      itemPathKey: 'root/fan[0]',
    });
    expect(requestedOperationId).toBe(createdInputs[0]?.operationId ?? '');
    expect(found).toEqual({
      sourceId: SOURCE_ID,
      worktreeId: WORKTREE_ID,
      branch: outcome.result.branch,
      path: '/tmp/worktree',
      policy: 'keep',
    });

    await h.resolver.ensureItemWorktree({
      orgId: ORG_ID,
      run,
      itemPathKey: 'root/fan[0]',
      itemKey: 'different-key',
      workspace: { kind: 'worktree-per-item' },
    });
    expect(createdInputs[1]?.operationId).toBe(createdInputs[0]?.operationId);
  });

  test('resolves source from issue binding and reports pending, failed and unavailable states', async () => {
    h.fakes.issues.findById = async () => issueRecord({ sourceId: SOURCE_ID });
    h.fakes.worktrees.listForIssue = async () => [];
    h.fakes.materializations.listForSource = async () => [];
    h.fakes.sources.findDefaultSource = async () => null;
    const fromIssue = await h.resolver.ensureItemWorktree({
      orgId: ORG_ID,
      run: runRecord(),
      itemPathKey: 'root/fan[0]',
      itemKey: 'a',
      issueId: ISSUE_ID,
      workspace: { kind: 'worktree-per-item' },
    });
    expect(fromIssue.ok).toBe(true);
    expect(createdInputs[0]?.issueId).toBe(ISSUE_ID);

    h.fakes.sources.findDefaultSource = async () => sourceRecord();
    h.fakes.createWorktree.execute = async (input: CreateRepositoryWorktreeInput) => ({
      id: WORKTREE_ID,
      orgId: ORG_ID,
      sourceId: input.sourceId,
      hostId: input.hostId,
      branch: input.branch,
      path: '/tmp/worktree',
      isPrimary: false,
      baseCommit: null,
      state: 'creating',
      activeRunId: null,
      operationId: input.operationId,
      issueId: null,
      lastErrorCode: null,
      dirty: null,
      unpushed: null,
      createdAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-01-02T03:04:05.000Z',
    });
    const pending = await h.resolver.ensureItemWorktree({
      orgId: ORG_ID,
      run: runRecord(),
      itemPathKey: 'root/fan[1]',
      itemKey: 'b',
      workspace: { kind: 'worktree-per-item' },
    });
    expect(pending).toMatchObject({ ok: false, pending: true });

    h.fakes.createWorktree.execute = async () => {
      throw new Error('worktree branch is already in use');
    };
    const failed = await h.resolver.ensureItemWorktree({
      orgId: ORG_ID,
      run: runRecord(),
      itemPathKey: 'root/fan[1]',
      itemKey: 'b',
      workspace: { kind: 'worktree-per-item' },
    });
    expect(failed).toMatchObject({
      ok: false,
      message: expect.stringContaining('worktree branch is already in use'),
      details: { code: 'workspace_unavailable', sourceId: SOURCE_ID },
    });

    h.fakes.issues.findById = async () => undefined;
    h.fakes.sources.findDefaultSource = async () => null;
    const noSource = await h.resolver.ensureItemWorktree({
      orgId: ORG_ID,
      run: runRecord(),
      itemPathKey: 'root/fan[2]',
      itemKey: 'c',
      workspace: { kind: 'worktree-per-item' },
    });
    expect(noSource).toMatchObject({
      ok: false,
      details: { code: 'workspace_unavailable' },
    });

    h.fakes.sources.findDefaultSource = async () => sourceRecord({ vcs: null });
    h.fakes.sources.findById = async () => sourceRecord({ vcs: null });
    const notGit = await h.resolver.ensureItemWorktree({
      orgId: ORG_ID,
      run: runRecord(),
      itemPathKey: 'root/fan[2]',
      itemKey: 'c',
      workspace: { kind: 'worktree-per-item' },
    });
    expect(notGit).toMatchObject({
      ok: false,
      message: expect.stringContaining('requires a git source'),
      details: { code: 'workspace_unavailable' },
    });
  });

  test('find ignores non-ready rows and cleanup follows keep, success and warning semantics', async () => {
    h.fakes.worktrees.findByOperationId = async () => worktreeRow({ state: 'failed' });
    expect(
      await h.resolver.findItemWorktree({
        orgId: ORG_ID,
        runId: 'run-1',
        itemPathKey: 'root/fan[0]',
      }),
    ).toBeUndefined();

    const kept = await h.resolver.cleanupItemWorktree({
      orgId: ORG_ID,
      result: readyResult(),
      policy: 'keep',
      success: true,
    });
    expect(kept).toEqual(readyResult());
    expect(deletedInputs).toHaveLength(0);

    const unsuccessful = await h.resolver.cleanupItemWorktree({
      orgId: ORG_ID,
      result: readyResult({ policy: 'cleanup-on-success' }),
      policy: 'cleanup-on-success',
      success: false,
    });
    expect(unsuccessful.policy).toBe('cleanup-on-success');
    expect(deletedInputs).toHaveLength(0);

    const cleaned = await h.resolver.cleanupItemWorktree({
      orgId: ORG_ID,
      result: readyResult({ policy: 'cleanup-on-success' }),
      policy: 'cleanup-on-success',
      success: true,
    });
    expect(cleaned.policy).toBe('cleanup-on-success');
    expect(deletedInputs).toEqual([
      { orgId: ORG_ID, sourceId: SOURCE_ID, worktreeId: WORKTREE_ID },
    ]);

    h.fakes.deleteWorktree.execute = async () => {
      throw new Error('worktree is dirty');
    };
    const warned = await h.resolver.cleanupItemWorktree({
      orgId: ORG_ID,
      result: readyResult({ policy: 'cleanup-on-success' }),
      policy: 'cleanup-on-success',
      success: true,
    });
    expect(warned).toMatchObject({
      worktreeId: WORKTREE_ID,
      policy: 'cleanup-on-success',
      warning: expect.stringContaining('worktree is dirty'),
    });
  });
});
