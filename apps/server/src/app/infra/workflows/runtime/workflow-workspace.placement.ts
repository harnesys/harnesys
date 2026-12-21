import type { WorkflowWorkspaceRef, WorkspaceRef } from '@harnesys/contracts';
import type { WorkflowRunRecord } from '../../../domain/workflow/run/workflow-run.ts';
import type { WorkflowScriptPlacement } from '../../../domain/workflow/run/workflow-script.port.ts';
import type { WorkflowWorkspaceDeps } from './workflow-workspace.deps.ts';
import {
  resolveWorkspaceHost,
  resolveWorkspaceRoot,
  unavailablePlacement,
} from './workflow-workspace.placement-host.ts';
import { composePath, errorMessage, isDirectory } from './workflow-workspace.util.ts';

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
  const workspace = input.workspace;
  if (workspace === undefined) {
    const base = deps.layout.ensureOrgWorkspaceSource(input.orgId);
    return localPlacement(deps, base, input.cwd);
  }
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
    threadRef === null ||
    threadRef === undefined ||
    threadRef.kind === 'inherit' ||
    threadRef.kind === 'thread'
  ) {
    const base = deps.layout.ensureOrgWorkspaceSource(input.orgId);
    return localPlacement(deps, base, input.cwd);
  }
  return await placeWorkflowScript(deps, { ...input, workspace: threadRef });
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
      return localPlacement(deps, folder.path, input.cwd);
    }
    const nodeError = await assertRemoteNode(deps, input.orgId, hostId);
    if (nodeError !== null) {
      return nodeError;
    }
    return {
      kind: 'remote',
      nodeId: hostId,
      cwd: composePath(folder.path, input.cwd, true),
    };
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
  const finalCwd = composePath(resolvedRoot, cwd, remote);
  if (remote) {
    return { kind: 'remote', nodeId: host, cwd: finalCwd };
  }
  return localPlacement(deps, finalCwd, undefined);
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

function localPlacement(
  deps: WorkflowWorkspaceDeps,
  base: string,
  cwd: string | undefined,
): WorkflowScriptPlacement {
  const resolved = composePath(base, cwd, false);
  if (!isDirectory(resolved)) {
    return {
      kind: 'unavailable',
      message: `workspace folder not found on host ${deps.machineConfig.get().id}: ${resolved}`,
      details: { code: 'workspace_unavailable', path: resolved },
    };
  }
  return { kind: 'local', cwd: resolved };
}
