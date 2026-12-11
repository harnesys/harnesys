import { type WorkspaceRef, WorkspaceRefSchema } from '@harnesys/contracts';
import type {
  AgentWorkspaceInput,
  AutomationPathUnavailable,
  AutomationWorkspacePort,
  AutomationWorkspaceView,
  CapabilityScope,
} from 'harnesys';
import type { HostFsLayoutPort } from '../../../domain/machine/host-fs-layout.port.ts';
import type { RepositoryWorktreePort } from '../../../domain/source/repository-worktree.port.ts';
import type { SourceMaterializationPort } from '../../../domain/source/source-materialization.port.ts';
import type {
  SourceRecord,
  SourceRegistryPort,
} from '../../../domain/source/source-registry.port.ts';
import { createOrgAgentPaths } from './org-agents-paths.ts';

export interface OrgAutomationsWorkspaceDeps {
  orgId: string;
  layout: HostFsLayoutPort;
  sources: SourceRegistryPort;
  materializations: SourceMaterializationPort;
  worktrees: RepositoryWorktreePort;
}

type FolderRef = Extract<WorkspaceRef, { kind: 'folder' }>;
type WorktreeRef = Extract<WorkspaceRef, { kind: 'worktree' }>;
type SourceOrWorktreeRef = Extract<WorkspaceRef, { kind: 'source' | 'worktree' }>;

export function createOrgAutomationsWorkspace(
  deps: OrgAutomationsWorkspaceDeps,
): AutomationWorkspacePort {
  const paths = createOrgAgentPaths({
    orgId: deps.orgId,
    sources: deps.sources,
    materializations: deps.materializations,
    worktrees: deps.worktrees,
    layout: deps.layout,
  });

  return {
    resolveWorkspace: (scope: CapabilityScope, input: AgentWorkspaceInput) =>
      paths.resolveWorkspace(scope, input),
    targetWorkspace: (scope: CapabilityScope, target: Record<string, unknown>) =>
      targetWorkspace(deps, scope, target),
  };
}

async function targetWorkspace(
  deps: OrgAutomationsWorkspaceDeps,
  scope: CapabilityScope,
  target: Record<string, unknown>,
): Promise<AutomationWorkspaceView | null> {
  const parsed = WorkspaceRefSchema.safeParse(target.workspace);
  if (!parsed.success) {
    return null;
  }
  const ref = parsed.data;
  if (ref.kind === 'inherit' || ref.kind === 'thread') {
    return null;
  }
  if (ref.kind === 'folder') {
    return folderTarget(ref, scope);
  }
  return await sourceTarget(deps, scope, ref);
}

function folderTarget(ref: FolderRef, scope: CapabilityScope): AutomationWorkspaceView {
  if (ref.hostId !== undefined && ref.hostId !== scope.hostId) {
    return unavailable('other-host');
  }
  return { path: ref.path, sourceName: null, host: null };
}

async function sourceTarget(
  deps: OrgAutomationsWorkspaceDeps,
  scope: CapabilityScope,
  ref: SourceOrWorktreeRef,
): Promise<AutomationWorkspaceView | null> {
  const source = await deps.sources.findById(scope.orgId, ref.sourceId);
  if (!source) {
    return null;
  }
  if (source.distribution.kind === 'ssh') {
    return { sourceName: source.name, host: null, pathUnavailable: 'ssh' };
  }
  const hostId = scope.hostId;
  if (!hostId) {
    return unavailable('unavailable');
  }
  if (isBoundToOtherHost(source, hostId)) {
    return { sourceName: source.name, host: null, pathUnavailable: 'other-host' };
  }
  if (ref.kind === 'worktree') {
    return await worktreeTarget(deps, scope, ref, source, hostId);
  }
  return await materializationTarget(deps, scope, ref, source, hostId);
}

function isBoundToOtherHost(source: SourceRecord, hostId: string): boolean {
  return (
    source.distribution.kind === 'host-bound' &&
    source.distribution.hostId !== undefined &&
    source.distribution.hostId !== hostId
  );
}

async function worktreeTarget(
  deps: OrgAutomationsWorkspaceDeps,
  scope: CapabilityScope,
  ref: WorktreeRef,
  source: SourceRecord,
  hostId: string,
): Promise<AutomationWorkspaceView> {
  const worktree = await deps.worktrees.findById(scope.orgId, ref.worktreeId);
  if (worktree?.state !== 'ready' || worktree.layoutVersion < 2) {
    return { sourceName: source.name, host: null, pathUnavailable: 'not-materialized' };
  }
  if (worktree.hostId !== hostId) {
    return { sourceName: source.name, host: null, pathUnavailable: 'other-host' };
  }
  return {
    path: withSubpath(worktree.path, ref.subpath),
    sourceName: source.name,
    host: null,
  };
}

async function materializationTarget(
  deps: OrgAutomationsWorkspaceDeps,
  scope: CapabilityScope,
  ref: SourceOrWorktreeRef,
  source: SourceRecord,
  hostId: string,
): Promise<AutomationWorkspaceView> {
  const materialization = await deps.materializations.find(scope.orgId, source.id, hostId);
  if (
    materialization?.state !== 'ready' ||
    materialization.layoutVersion < 2 ||
    !materialization.localPath
  ) {
    return { sourceName: source.name, host: null, pathUnavailable: 'not-materialized' };
  }
  return {
    path: withSubpath(materialization.localPath, ref.subpath),
    sourceName: source.name,
    host: null,
  };
}

function unavailable(reason: AutomationPathUnavailable): AutomationWorkspaceView {
  return { sourceName: null, host: null, pathUnavailable: reason };
}

function withSubpath(root: string, subpath: string | undefined): string {
  if (!subpath) {
    return root;
  }
  return `${root.replace(/\/+$/, '')}/${subpath}`;
}
