import { realpath } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import type { WorkspaceRef } from '@harnesys/contracts';
import type {
  AgentSourceView,
  AgentSourceViewRequest,
  ResolvedSourcePathRef,
  SourcePathResolveRequest,
} from 'harnesys';
import { type AgentWorkspaceInput, type CapabilityScope, codedRunError } from 'harnesys';
import { SourcePathResolver } from '../../../application/source/source-path-resolver.ts';
import {
  SourcePathView,
  type SourcePathViewRecord,
} from '../../../application/source/source-path-view.ts';
import { workspaceProtectedRoots } from '../../../application/threads/resolve-run-environment.ts';
import type { HostFsLayoutPort } from '../../../domain/machine/host-fs-layout.port.ts';
import type { RepositoryWorktreePort } from '../../../domain/source/repository-worktree.port.ts';
import type { SourceMaterializationPort } from '../../../domain/source/source-materialization.port.ts';
import type { SourceRegistryPort } from '../../../domain/source/source-registry.port.ts';
import {
  assertFolderAllowed,
  assertRelativeSubpath,
} from '../../../domain/thread/run-environment.ts';
import { SourcePathRegistryAdapter } from '../../source/source-path-registry.adapter.ts';

export interface OrgAgentPathDeps {
  orgId: string;
  sources: SourceRegistryPort;
  materializations: SourceMaterializationPort;
  worktrees: RepositoryWorktreePort;
  layout: HostFsLayoutPort;
}

export interface OrgAgentResolvedSourcePath {
  path: string;
  sourceId: string;
}

export interface OrgAgentPaths {
  resolveWorkspace(scope: CapabilityScope, input: AgentWorkspaceInput): Promise<WorkspaceRef>;
  resolvePath(input: SourcePathResolveRequest): Promise<ResolvedSourcePathRef>;
  sourceView(input: AgentSourceViewRequest): Promise<AgentSourceView | null>;
  resolveSourcePaths(
    scope: CapabilityScope,
    paths: readonly string[],
  ): Promise<OrgAgentResolvedSourcePath[]>;
  sourcePathsByIds(
    scope: CapabilityScope,
    sourceIds: readonly string[],
  ): Promise<Record<string, string | null>>;
}

interface AgentWorkspacePathInput {
  kind: 'source' | 'worktree' | 'folder';
  path: string;
  subpath?: string;
}

function hostIdOf(scope: CapabilityScope): string {
  const hostId = scope.hostId?.trim() ?? '';
  if (!hostId) {
    throw codedRunError('RUN_HOST_UNKNOWN', 'run host is unknown for a path operation');
  }
  return hostId;
}

function thrownCode(error: unknown): string | null {
  const candidate = error as { errorCode?: unknown; code?: unknown };
  if (typeof candidate.errorCode === 'string' && candidate.errorCode.length > 0) {
    return candidate.errorCode;
  }
  return typeof candidate.code === 'string' && candidate.code.length > 0 ? candidate.code : null;
}

function pathError(error: unknown, fallback: string): Error {
  const code = thrownCode(error);
  const message = error instanceof Error ? error.message : (code ?? String(error));
  if (code?.startsWith('SOURCE_PATH_')) {
    return codedRunError(code, `${message} (${code})`);
  }
  return codedRunError(fallback, `${message} (${fallback})`);
}

function pathUnavailableOf(
  row: SourcePathViewRecord,
): 'legacy' | 'ssh' | 'not-materialized' | null {
  if (row.path !== null) {
    return null;
  }
  if (row.state === 'legacy') {
    return 'legacy';
  }
  if (row.pathKind === 'remote') {
    return 'ssh';
  }
  return 'not-materialized';
}

function workspaceError(error: unknown): Error {
  const code = thrownCode(error);
  const message = error instanceof Error ? error.message : String(error);
  if (code === 'RUN_HOST_UNKNOWN' || code?.startsWith('SOURCE_PATH_')) {
    return codedRunError(code, `${message} (${code})`);
  }
  return codedRunError('spawn_workspace_invalid', `${message} (spawn_workspace_invalid)`);
}

function joinSubpath(inner: string | null, outer: string | undefined): string | undefined {
  if (outer === undefined || outer.trim() === '') {
    return inner === null ? undefined : inner;
  }
  assertRelativeSubpath(outer);
  return inner === null ? outer : `${inner}/${outer}`;
}

async function canonicalFolder(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch {
    return path;
  }
}

export function createOrgAgentPaths(deps: OrgAgentPathDeps): OrgAgentPaths {
  const resolver = new SourcePathResolver(
    deps.sources,
    deps.materializations,
    deps.worktrees,
    new SourcePathRegistryAdapter(deps.materializations, deps.worktrees),
  );
  const view = new SourcePathView(deps.sources, deps.materializations, deps.worktrees);

  async function resolvePathWorkspace(
    scope: CapabilityScope,
    input: AgentWorkspacePathInput,
  ): Promise<WorkspaceRef> {
    const hostId = hostIdOf(scope);
    if (!isAbsolute(input.path)) {
      throw codedRunError(
        'spawn_workspace_invalid',
        `workspace path must be absolute: ${input.path} (spawn_workspace_invalid)`,
      );
    }
    try {
      const resolved = await resolver.resolve({
        orgId: scope.orgId,
        hostId,
        absolutePath: input.path,
        allow: 'source-or-worktree',
      });
      const subpath = joinSubpath(resolved.subpath, input.subpath);
      if (resolved.kind === 'worktree') {
        return {
          kind: 'worktree',
          sourceId: resolved.source.id,
          worktreeId: resolved.worktree.id,
          ...(subpath === undefined ? {} : { subpath }),
        };
      }
      return {
        kind: 'source',
        sourceId: resolved.source.id,
        ...(subpath === undefined ? {} : { subpath }),
      };
    } catch (error) {
      if (input.kind !== 'folder' || thrownCode(error) !== 'SOURCE_PATH_NOT_FOUND') {
        throw workspaceError(error);
      }
    }
    const folder = await folderPathOf(input);
    assertFolderAllowed(workspaceProtectedRoots(deps.layout, deps.orgId), folder);
    return { kind: 'folder', path: folder, hostId };
  }

  async function folderPathOf(input: AgentWorkspacePathInput): Promise<string> {
    if (input.subpath === undefined || input.subpath.trim() === '') {
      return await canonicalFolder(input.path);
    }
    assertRelativeSubpath(input.subpath);
    return join(await canonicalFolder(input.path), input.subpath);
  }

  return {
    async resolveWorkspace(scope, input) {
      if (input.kind === 'inherit' || input.kind === 'thread') {
        return input;
      }
      return await resolvePathWorkspace(scope, input);
    },
    async resolvePath(input) {
      const resolved = await resolver.resolve({
        orgId: input.orgId,
        hostId: input.hostId,
        absolutePath: input.path,
        allow: input.allow,
      });
      return {
        kind: resolved.kind,
        sourceId: resolved.source.id,
        sourceName: resolved.source.name,
        sourcePath: resolved.root,
        worktree:
          resolved.kind === 'worktree'
            ? {
                id: resolved.worktree.id,
                path: resolved.worktree.path,
                branch: resolved.worktree.branch,
              }
            : null,
      };
    },
    async sourceView(input) {
      const row = await view.view(input.orgId, input.sourceId, input.hostId);
      if (row === null) {
        return null;
      }
      const source = await deps.sources.findById(input.orgId, input.sourceId);
      if (!source) {
        return null;
      }
      return { name: source.name, path: row.path, pathUnavailable: pathUnavailableOf(row) };
    },
    async resolveSourcePaths(scope, paths) {
      const hostId = hostIdOf(scope);
      try {
        const resolved = await resolver.resolveMany({
          orgId: scope.orgId,
          hostId,
          paths,
          allow: 'source',
        });
        return resolved.map((entry) => ({ path: entry.root, sourceId: entry.source.id }));
      } catch (error) {
        throw pathError(error, 'SOURCE_PATH_NOT_FOUND');
      }
    },
    async sourcePathsByIds(scope, sourceIds) {
      const hostId = hostIdOf(scope);
      const rows = await view.viewMany(scope.orgId, sourceIds, hostId);
      const out: Record<string, string | null> = {};
      for (const sourceId of sourceIds) {
        const row = rows.get(sourceId);
        out[sourceId] = row?.pathKind === 'local' ? row.path : null;
      }
      return out;
    },
  };
}
