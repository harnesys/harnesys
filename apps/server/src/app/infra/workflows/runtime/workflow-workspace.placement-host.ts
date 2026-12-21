import type { WorkspaceRef } from '@harnesys/contracts';
import type { SourceRecord } from '../../../domain/source/source-registry.port.ts';
import { boundHostId } from '../../../domain/source/ui-visibility.policy.ts';
import { assertRelativeSubpath } from '../../../domain/thread/run-environment.ts';
import type { WorkflowScriptPlacement } from '../../../domain/workflow/run/workflow-script.port.ts';
import type { WorkflowWorkspaceDeps } from './workflow-workspace.deps.ts';
import { composePath, errorMessage } from './workflow-workspace.util.ts';

export type PlacementFailure = Extract<WorkflowScriptPlacement, { kind: 'unavailable' }>;

export function unavailablePlacement(
  message: string,
  details?: Record<string, unknown>,
): PlacementFailure {
  return {
    kind: 'unavailable',
    message,
    ...(details === undefined ? {} : { details }),
  };
}

export async function resolveWorkspaceHost(
  deps: WorkflowWorkspaceDeps,
  orgId: string,
  workspace: Extract<WorkspaceRef, { kind: 'source' | 'worktree' }>,
): Promise<string | PlacementFailure> {
  if (workspace.kind === 'worktree') {
    const row = await deps.worktrees.findById(orgId, workspace.worktreeId);
    if (row === null || row.sourceId !== workspace.sourceId) {
      return unavailablePlacement(`workspace worktree not found: ${workspace.worktreeId}`, {
        code: 'workspace_unavailable',
        worktreeId: workspace.worktreeId,
      });
    }
    if (row.state !== 'ready') {
      return unavailablePlacement(`worktree ${workspace.worktreeId} is not ready`, {
        code: 'workspace_unavailable',
        worktreeId: workspace.worktreeId,
      });
    }
    return row.hostId;
  }
  const source = await deps.sources.findById(orgId, workspace.sourceId);
  if (source === null) {
    return unavailablePlacement(`workspace source not found: ${workspace.sourceId}`, {
      code: 'workspace_unavailable',
      sourceId: workspace.sourceId,
    });
  }
  const selected = boundHostId(source.distribution) ?? (await readySourceHost(deps, orgId, source));
  if (selected === undefined) {
    return unavailablePlacement(
      `no ready host for source ${source.id} (prepare the source first)`,
      {
        code: 'workspace_unavailable',
        sourceId: source.id,
      },
    );
  }
  return selected;
}

export async function resolveWorkspaceRoot(
  deps: WorkflowWorkspaceDeps,
  orgId: string,
  workspace: Extract<WorkspaceRef, { kind: 'source' | 'worktree' }>,
  hostId: string,
  remote: boolean,
): Promise<string | PlacementFailure> {
  try {
    const resolved = await deps.sourceLocation.resolve({
      orgId,
      sourceId: workspace.sourceId,
      hostId,
      ...(workspace.kind === 'worktree' ? { worktreeId: workspace.worktreeId } : {}),
    });
    let resolvedRoot = resolved.absoluteRoot;
    if (workspace.subpath !== undefined) {
      assertRelativeSubpath(workspace.subpath);
      resolvedRoot = composePath(resolvedRoot, workspace.subpath, remote);
    }
    return resolvedRoot;
  } catch (error) {
    return unavailablePlacement(errorMessage(error), {
      code: 'workspace_unavailable',
      sourceId: workspace.sourceId,
      hostId,
    });
  }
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
