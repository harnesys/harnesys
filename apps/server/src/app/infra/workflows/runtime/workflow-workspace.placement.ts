import { realpathSync } from 'node:fs';
import type { WorkflowWorkspaceRef, WorkspaceRef } from '@harnesys/contracts';
import type { WorkflowRunRecord } from '../../../domain/workflow/run/workflow-run.ts';
import type { WorkflowScriptPlacement } from '../../../domain/workflow/run/workflow-script.port.ts';
import { issueIdOfWorkflowRun } from '../../../domain/workflow/run/workflow-workspace.port.ts';
import type { WorkflowWorkspaceDeps } from './workflow-workspace.deps.ts';
import {
  resolveWorkspaceHost,
  resolveWorkspaceRoot,
  unavailablePlacement,
} from './workflow-workspace.placement-host.ts';
import {
  errorMessage,
  isDirectory,
  isPathInside,
  resolveCwdWithinRoot,
} from './workflow-workspace.util.ts';

export type IssueWorkspaceRefResolution =
  | { ok: true; ref: Extract<WorkspaceRef, { kind: 'source' | 'worktree' }> }
  | { ok: false; message: string; details?: Record<string, unknown> };

export async function threadWorkspaceRefOfRun(
  deps: WorkflowWorkspaceDeps,
  orgId: string,
  run: WorkflowRunRecord,
): Promise<WorkflowWorkspaceRef | null | undefined> {
  const threadId = run.originRef?.threadId;
  if (threadId === undefined) {
    return undefined;
  }
  const thread = await deps.threads.findById(orgId, threadId);
  return thread?.workspaceRef ?? null;
}

export async function resolveIssueWorkspaceRef(
  deps: WorkflowWorkspaceDeps,
  orgId: string,
  issueId: string,
): Promise<IssueWorkspaceRefResolution> {
  const issue = await deps.issues.findById(orgId, issueId);
  if (issue === undefined) {
    return {
      ok: false,
      message: `issue not found for issue workspace: ${issueId}`,
      details: { code: 'workspace_unavailable', issueId },
    };
  }
  const worktrees = await deps.worktrees.listForIssue(orgId, issueId);
  const bound = worktrees.find((row) => row.state === 'ready');
  if (bound !== undefined) {
    return {
      ok: true,
      ref: {
        kind: 'worktree',
        sourceId: bound.sourceId,
        worktreeId: bound.id,
        ...(issue.workspaceSubpath === null ? {} : { subpath: issue.workspaceSubpath }),
      },
    };
  }
  if (worktrees.some((row) => row.state === 'creating')) {
    return {
      ok: false,
      message: `issue worktree for ${issueId} is not ready yet`,
      details: { code: 'workspace_unavailable', issueId },
    };
  }
  const sourceId = issue.sourceId ?? (await deps.sources.findDefaultSource(orgId))?.id;
  if (sourceId === undefined) {
    return {
      ok: false,
      message: `issue ${issueId} has no source bound and the organization has no default source`,
      details: { code: 'workspace_unavailable', issueId },
    };
  }
  const source = await deps.sources.findById(orgId, sourceId);
  if (source === null) {
    return {
      ok: false,
      message: `issue workspace source not found: ${sourceId}`,
      details: { code: 'workspace_unavailable', sourceId },
    };
  }
  if (issue.branch !== null) {
    const rows = await deps.worktrees.listForSource(orgId, sourceId);
    const branchWorktree = rows.find((row) => row.branch === issue.branch && row.state === 'ready');
    if (branchWorktree !== undefined) {
      return {
        ok: true,
        ref: {
          kind: 'worktree',
          sourceId,
          worktreeId: branchWorktree.id,
          ...(issue.workspaceSubpath === null ? {} : { subpath: issue.workspaceSubpath }),
        },
      };
    }
  }
  return {
    ok: true,
    ref: {
      kind: 'source',
      sourceId,
      ...(issue.workspaceSubpath === null ? {} : { subpath: issue.workspaceSubpath }),
    },
  };
}

interface ScriptPlacementInput {
  orgId: string;
  workspace?: WorkflowWorkspaceRef;
  cwd?: string;
  issueId?: string;
  runId: string;
}

export async function placeWorkflowScript(
  deps: WorkflowWorkspaceDeps,
  input: ScriptPlacementInput,
): Promise<WorkflowScriptPlacement> {
  const workspace = input.workspace ?? { kind: 'inherit' };
  if (workspace.kind === 'worktree-per-item') {
    return unavailablePlacement(
      'worktree-per-item script workspace must be resolved by the foreach runner',
      { code: 'workspace_unavailable' },
    );
  }
  if (workspace.kind === 'issue') {
    return await placeIssueScript(deps, input);
  }
  if (workspace.kind === 'inherit' || workspace.kind === 'thread') {
    return await placeInheritedScript(deps, input);
  }
  if (workspace.kind === 'folder') {
    return await placeFolderScript(deps, input, workspace);
  }
  return await placeSourceOrWorktree(deps, input.orgId, workspace, input.cwd);
}

async function placeIssueScript(
  deps: WorkflowWorkspaceDeps,
  input: ScriptPlacementInput,
): Promise<WorkflowScriptPlacement> {
  if (input.issueId === undefined) {
    return unavailablePlacement('issue script workspace requires an issue context', {
      code: 'workspace_unavailable',
    });
  }
  const resolved = await resolveIssueWorkspaceRef(deps, input.orgId, input.issueId);
  if (!resolved.ok) {
    return unavailablePlacement(resolved.message, resolved.details);
  }
  return await placeSourceOrWorktree(deps, input.orgId, resolved.ref, input.cwd);
}

async function placeInheritedScript(
  deps: WorkflowWorkspaceDeps,
  input: ScriptPlacementInput,
): Promise<WorkflowScriptPlacement> {
  const run = await deps.runs.find(input.orgId, input.runId);
  const threadRef =
    run === undefined ? null : await threadWorkspaceRefOfRun(deps, input.orgId, run);
  if (
    threadRef !== null &&
    threadRef !== undefined &&
    threadRef.kind !== 'inherit' &&
    threadRef.kind !== 'thread'
  ) {
    return await placeWorkflowScript(deps, { ...input, workspace: threadRef });
  }
  const issueId = input.issueId ?? (run === undefined ? undefined : issueIdOfWorkflowRun(run));
  if (issueId !== undefined) {
    const issueRef = await resolveIssueWorkspaceRef(deps, input.orgId, issueId);
    if (issueRef.ok) {
      return await placeWorkflowScript(deps, { ...input, workspace: issueRef.ref });
    }
  }
  const defaultSource = await deps.sources.findDefaultSource(input.orgId);
  if (defaultSource !== null) {
    return await placeWorkflowScript(deps, {
      ...input,
      workspace: { kind: 'source', sourceId: defaultSource.id },
    });
  }
  const base = deps.layout.ensureOrgWorkspaceSource(input.orgId);
  return localPlacement(base, input.cwd);
}

async function placeFolderScript(
  deps: WorkflowWorkspaceDeps,
  input: ScriptPlacementInput,
  workspace: Extract<WorkspaceRef, { kind: 'folder' }>,
): Promise<WorkflowScriptPlacement> {
  try {
    const resolved = await deps.threadWorkspace.resolveRef(input.orgId, workspace);
    const folder = resolved?.kind === 'folder' ? resolved : workspace;
    const hostId = folder.hostId ?? deps.machineConfig.get().id;
    if (hostId === deps.machineConfig.get().id) {
      return localPlacement(folder.path, input.cwd);
    }
    const nodeError = await assertRemoteNode(deps, input.orgId, hostId);
    if (nodeError !== null) {
      return nodeError;
    }
    const cwd = resolveCwdWithinRoot(folder.path, input.cwd, true);
    if (!cwd.ok) {
      return unavailablePlacement(cwd.message, {
        code: cwd.code,
        workspaceRoot: cwd.workspaceRoot,
        cwd: cwd.cwd,
      });
    }
    return { kind: 'remote', nodeId: hostId, cwd: cwd.path };
  } catch (error) {
    return unavailablePlacement(errorMessage(error), { code: 'workspace_unavailable' });
  }
}

async function placeSourceOrWorktree(
  deps: WorkflowWorkspaceDeps,
  orgId: string,
  workspace: Extract<WorkspaceRef, { kind: 'source' | 'worktree' }>,
  cwd: string | undefined,
): Promise<WorkflowScriptPlacement> {
  const host = await resolveWorkspaceHost(deps, orgId, workspace);
  if (typeof host !== 'string') {
    return host;
  }
  const remote = host !== deps.machineConfig.get().id;
  if (remote) {
    const nodeError = await assertRemoteNode(deps, orgId, host);
    if (nodeError !== null) {
      return nodeError;
    }
  }
  const resolvedRoot = await resolveWorkspaceRoot(deps, orgId, workspace, host, remote);
  if (typeof resolvedRoot !== 'string') {
    return resolvedRoot;
  }
  if (remote) {
    const resolvedCwd = resolveCwdWithinRoot(resolvedRoot, cwd, true);
    if (!resolvedCwd.ok) {
      return unavailablePlacement(resolvedCwd.message, {
        code: resolvedCwd.code,
        workspaceRoot: resolvedCwd.workspaceRoot,
        cwd: resolvedCwd.cwd,
      });
    }
    return { kind: 'remote', nodeId: host, cwd: resolvedCwd.path };
  }
  return localPlacement(resolvedRoot, cwd);
}

async function assertRemoteNode(
  deps: WorkflowWorkspaceDeps,
  orgId: string,
  hostId: string,
): Promise<Extract<WorkflowScriptPlacement, { kind: 'unavailable' }> | null> {
  const node = await deps.nodes.findById(orgId, hostId);
  if (node === null) {
    return {
      kind: 'unavailable',
      message: `workspace host node not found: ${hostId}`,
      details: { code: 'workspace_unavailable', hostId },
    };
  }
  return null;
}

function localPlacement(base: string, cwd: string | undefined): WorkflowScriptPlacement {
  if (!isDirectory(base)) {
    return {
      kind: 'unavailable',
      message: `workspace folder not found: ${base}`,
      details: { code: 'workspace_unavailable', path: base },
    };
  }
  const resolved = resolveCwdWithinRoot(base, cwd, false);
  if (!resolved.ok) {
    return {
      kind: 'unavailable',
      message: resolved.message,
      details: {
        code: resolved.code,
        workspaceRoot: resolved.workspaceRoot,
        cwd: resolved.cwd,
      },
    };
  }
  if (!isDirectory(resolved.path)) {
    return {
      kind: 'unavailable',
      message: `cwd not found or not a directory: ${resolved.path}`,
      details: {
        code: 'cwd_not_found',
        path: resolved.path,
        workspaceRoot: base,
      },
    };
  }
  try {
    const realBase = realpathSync(base);
    const realCwd = realpathSync(resolved.path);
    if (!isPathInside(realBase, realCwd) || !isDirectory(realCwd)) {
      return {
        kind: 'unavailable',
        message: `cwd escapes the workspace root: ${cwd ?? resolved.path}`,
        details: {
          code: 'cwd_outside_workspace',
          workspaceRoot: realBase,
          path: realCwd,
        },
      };
    }
  } catch {
    return {
      kind: 'unavailable',
      message: `cwd not found or not a directory: ${resolved.path}`,
      details: {
        code: 'cwd_not_found',
        path: resolved.path,
        workspaceRoot: base,
      },
    };
  }
  return { kind: 'local', cwd: resolved.path };
}
