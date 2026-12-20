import type { WorkspaceRef, WorkflowWorkspaceRef } from '@harnesys/contracts';
import { boundHostId } from '../../../domain/source/ui-visibility.policy.ts';
import type { SourceRecord } from '../../../domain/source/source-registry.port.ts';
import { assertRelativeSubpath } from '../../../domain/thread/run-environment.ts';
import type { WorkflowScriptPlacement } from '../../../domain/workflow/run/workflow-script.port.ts';
import type { WorkflowRunRecord } from '../../../domain/workflow/run/workflow-run.ts';
import type { WorkflowWorkspaceDeps } from './workflow-workspace.deps.ts';
import {
  composePath,
  errorMessage,
  isDirectory,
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
    const branchWorktree = rows.find(
      (row) => row.branch === issue.branch && row.state === 'ready',
    );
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

export async function placeWorkflowScript(
  deps: WorkflowWorkspaceDeps,
  input: {
    orgId: string;
    workspace?: WorkflowWorkspaceRef;
    cwd?: string;
    issueId?: string;
    runId: string;
  },
): Promise<WorkflowScriptPlacement> {
  let workspace = input.workspace;
  if (workspace?.kind === 'worktree-per-item') {
    return {
      kind: 'unavailable',
      message: 'worktree-per-item script workspace must be resolved by the foreach runner',
      details: { code: 'workspace_unavailable' },
    };
  }
  if (workspace?.kind === 'issue') {
    if (input.issueId === undefined) {
      return {
        kind: 'unavailable',
        message: 'issue script workspace requires an issue context',
        details: { code: 'workspace_unavailable' },
      };
    }
    const resolved = await resolveIssueWorkspaceRef(deps, input.orgId, input.issueId);
    if (!resolved.ok) {
      return {
        kind: 'unavailable',
        message: resolved.message,
        ...(resolved.details === undefined ? {} : { details: resolved.details }),
      };
    }
    workspace = resolved.ref;
  }
  if (workspace?.kind === 'inherit' || workspace?.kind === 'thread') {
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
  if (workspace === undefined) {
    const base = deps.layout.ensureOrgWorkspaceSource(input.orgId);
    return localPlacement(deps, base, input.cwd);
  }
  if (workspace.kind === 'folder') {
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
      return {
        kind: 'unavailable',
        message: errorMessage(error),
        details: { code: 'workspace_unavailable' },
      };
    }
  }
  return await placeSourceOrWorktree(deps, input.orgId, workspace, input.cwd);
}

async function placeSourceOrWorktree(
  deps: WorkflowWorkspaceDeps,
  orgId: string,
  workspace: Extract<WorkspaceRef, { kind: 'source' | 'worktree' }>,
  cwd: string | undefined,
): Promise<WorkflowScriptPlacement> {
  let hostId: string;
  if (workspace.kind === 'worktree') {
    const row = await deps.worktrees.findById(orgId, workspace.worktreeId);
    if (row === null || row.sourceId !== workspace.sourceId) {
      return {
        kind: 'unavailable',
        message: `workspace worktree not found: ${workspace.worktreeId}`,
        details: { code: 'workspace_unavailable', worktreeId: workspace.worktreeId },
      };
    }
    if (row.state !== 'ready') {
      return {
        kind: 'unavailable',
        message: `worktree ${workspace.worktreeId} is not ready`,
        details: { code: 'workspace_unavailable', worktreeId: workspace.worktreeId },
      };
    }
    hostId = row.hostId;
  } else {
    const source = await deps.sources.findById(orgId, workspace.sourceId);
    if (source === null) {
      return {
        kind: 'unavailable',
        message: `workspace source not found: ${workspace.sourceId}`,
        details: { code: 'workspace_unavailable', sourceId: workspace.sourceId },
      };
    }
    const selected = boundHostId(source.distribution) ?? (await readySourceHost(deps, orgId, source));
    if (selected === undefined) {
      return {
        kind: 'unavailable',
        message: `no ready host for source ${source.id} (prepare the source first)`,
        details: { code: 'workspace_unavailable', sourceId: source.id },
      };
    }
    hostId = selected;
  }
  const remote = hostId !== deps.machineConfig.get().id;
  if (remote) {
    const nodeError = await assertRemoteNode(deps, orgId, hostId);
    if (nodeError !== null) {
      return nodeError;
    }
  }
  let resolvedRoot: string;
  try {
    const resolved = await deps.sourceLocation.resolve({
      orgId,
      sourceId: workspace.sourceId,
      hostId,
      ...(workspace.kind === 'worktree' ? { worktreeId: workspace.worktreeId } : {}),
    });
    resolvedRoot = resolved.absoluteRoot;
    if (workspace.subpath !== undefined) {
      assertRelativeSubpath(workspace.subpath);
      resolvedRoot = composePath(resolvedRoot, workspace.subpath, remote);
    }
  } catch (error) {
    return {
      kind: 'unavailable',
      message: errorMessage(error),
      details: {
        code: 'workspace_unavailable',
        sourceId: workspace.sourceId,
        hostId,
      },
    };
  }
  const finalCwd = composePath(resolvedRoot, cwd, remote);
  if (remote) {
    return { kind: 'remote', nodeId: hostId, cwd: finalCwd };
  }
  return localPlacement(deps, finalCwd, undefined);
}

async function readySourceHost(
  deps: WorkflowWorkspaceDeps,
  orgId: string,
  source: SourceRecord,
): Promise<string | undefined> {
  const localHostId = deps.machineConfig.get().id;
  const materials = await deps.materializations.listForSource(orgId, source.id);
  const ready = materials.filter(
    (record) => record.state === 'ready' && (record.localPath?.trim() ?? '').length > 0,
  );
  const local = ready.find((record) => record.hostId === localHostId);
  if (local !== undefined) {
    return local.hostId;
  }
  const first = ready[0];
  if (first !== undefined) {
    return first.hostId;
  }
  const projections = await deps.materializations.listProjectionsForSource(orgId, source.id);
  const readyProjections = projections.filter(
    (record) => record.state === 'ready' && (record.localPath?.trim() ?? '').length > 0,
  );
  const localProjection = readyProjections.find((record) => record.hostId === localHostId);
  return localProjection?.hostId ?? readyProjections[0]?.hostId;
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
