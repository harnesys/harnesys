import type { IssueRecord } from '../../domain/issue/issue.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { RepositoryWorktree } from '../../domain/source/repository-worktree.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import type { SourceRecord } from '../../domain/source/source-registry.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';

const NOW = new Date(0).toISOString();

export function sourceRecord(id: string): SourceRecord {
  return {
    id,
    orgId: 'org-1',
    name: id,
    description: null,
    distribution: { kind: 'host-bound', hostId: 'host-1' },
    uiVisibility: 'org',
    managed: true,
    vcs: null,
    availability: { hostIds: [] },
    lspJson: null,
    fingerprintJson: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

export function createSources(parts: {
  byId?: SourceRecord | null;
  workspace?: SourceRecord | null;
}): SourceRegistryPort {
  const port: Pick<SourceRegistryPort, 'findById' | 'findManagedWorkspace'> = {
    findById: async (_orgId, sourceId) => (parts.byId?.id === sourceId ? parts.byId : null),
    findManagedWorkspace: async () => parts.workspace ?? null,
  };
  return port as SourceRegistryPort;
}

export function primaryRecord(): RepositoryWorktree {
  return {
    id: 'wt-primary',
    orgId: 'org-1',
    sourceId: 'src-1',
    hostId: 'host-1',
    branch: 'main',
    path: '/org/src',
    pathKey: '/org/src',
    isPrimary: true,
    layoutVersion: 2,
    baseCommit: null,
    state: 'ready',
    activeRunId: null,
    operationId: 'op-primary',
    issueId: null,
    lastErrorCode: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

export function createWorktrees(
  active: RepositoryWorktree | null,
  primary: RepositoryWorktree | null = primaryRecord(),
): RepositoryWorktreePort {
  const port: Pick<RepositoryWorktreePort, 'findPrimary' | 'findActiveByBranch' | 'listForHost'> = {
    findPrimary: async () => primary,
    findActiveByBranch: async () => active,
    listForHost: async () => [],
  };
  return port as RepositoryWorktreePort;
}

export function createMaterializations(localPath: string | null): SourceMaterializationPort {
  const record =
    localPath === null
      ? null
      : {
          orgId: 'org-1',
          sourceId: 'src-1',
          hostId: 'host-1',
          origin: 'managed' as const,
          localPath,
          pathKey: localPath,
          layoutVersion: 2 as const,
          operationId: 'op-1',
          state: 'ready' as const,
          revision: 1,
          updatedAt: NOW,
          lastError: null,
          lastConflictPaths: [],
          refreshRequired: false,
        };
  const port: Pick<
    SourceMaterializationPort,
    'find' | 'findProjection' | 'listForSource' | 'listProjectionsForSource'
  > = {
    find: async () => record,
    findProjection: async () => null,
    listForSource: async () => (record === null ? [] : [record]),
    listProjectionsForSource: async () => [],
  };
  return port as SourceMaterializationPort;
}

export function createDriver(
  branch: string | null,
  seen: { path?: string } = {},
): SourceDriverPort {
  const port: Pick<SourceDriverPort, 'kind' | 'observeWorktree'> = {
    kind: 'git',
    observeWorktree: (path) => {
      seen.path = path;
      return Promise.resolve({ dirty: false, unpushed: false, branch, head: null });
    },
  };
  return port as SourceDriverPort;
}

export function workspaceInput(parts: {
  issue: IssueRecord;
  sources: SourceRegistryPort;
  worktrees?: RepositoryWorktreePort;
  materializations?: SourceMaterializationPort;
  driver?: SourceDriverPort;
}) {
  return {
    orgId: 'org-1',
    localHostId: 'host-1',
    issue: parts.issue,
    sources: parts.sources,
    worktrees: parts.worktrees ?? createWorktrees(null),
    materializations: parts.materializations ?? createMaterializations('/org/wt/checkout'),
    driver: parts.driver ?? createDriver('main'),
  };
}
