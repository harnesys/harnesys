import { Injectable } from '@harnesys/brix';
import { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { RepositoryWorktree } from '../../domain/source/repository-worktree.ts';
import {
  LegacyLayoutUnsupportedException,
  SourceCapabilityUnavailableException,
  SourceHostMismatchException,
  SourceMaterializationAbsentException,
  SourceMaterializationFailedException,
  WorktreeNotFoundException,
  WorktreeSourceNotReadyException,
} from '../../domain/source/source.error.ts';
import { sourceCapabilityRemedy } from '../../domain/source/source-capabilities.ts';
import {
  type ResolvedSourceLocation,
  type ResolveSourceLocationInput,
  SourceLocationPort,
} from '../../domain/source/source-location.port.ts';
import type {
  MaterializationProjectionRecord,
  MaterializationRecord,
} from '../../domain/source/source-materialization.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import type { SourceRecord } from '../../domain/source/source-registry.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { boundHostId } from '../../domain/source/ui-visibility.policy.ts';

type MaterializationStateRecord = MaterializationRecord | MaterializationProjectionRecord;

export interface ResolveSourceLocationDeps {
  findSource: (orgId: string, sourceId: string) => Promise<SourceRecord | null>;
  findMaterialization: (
    orgId: string,
    sourceId: string,
    hostId: string,
  ) => Promise<MaterializationRecord | null>;
  findProjection: (
    orgId: string,
    sourceId: string,
    hostId: string,
  ) => Promise<MaterializationProjectionRecord | null>;
  findWorktree: (orgId: string, worktreeId: string) => Promise<RepositoryWorktree | null>;
  connectionName?: (orgId: string, connectionId: string) => Promise<string | null>;
}

@Injectable()
export class SourceLocationAdapter extends SourceLocationPort {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly connections: HostConnectionRepositoryPort,
  ) {
    super();
  }

  async resolve(input: ResolveSourceLocationInput): Promise<ResolvedSourceLocation> {
    return resolveSourceLocation(
      {
        findSource: (orgId, sourceId) => this.sources.findById(orgId, sourceId),
        findMaterialization: (orgId, sourceId, hostId) =>
          this.materializations.find(orgId, sourceId, hostId),
        findProjection: (orgId, sourceId, hostId) =>
          this.materializations.findProjection(orgId, sourceId, hostId),
        findWorktree: (orgId, worktreeId) => this.worktrees.findById(orgId, worktreeId),
        connectionName: async (orgId, connectionId) =>
          (await this.connections.findById(orgId, connectionId))?.name ?? null,
      },
      input,
    );
  }
}

async function assertLocalSourcePath(
  source: SourceRecord | null,
  input: ResolveSourceLocationInput,
  deps: ResolveSourceLocationDeps,
): Promise<void> {
  if (source?.distribution.kind === 'ssh') {
    const name =
      (await deps.connectionName?.(input.orgId, source.distribution.connectionId)) ?? null;
    throw new SourceCapabilityUnavailableException(
      input.sourceId,
      'files',
      sourceCapabilityRemedy(source.distribution, 'files', name),
    );
  }
  if (!source) {
    return;
  }
  const bound = boundHostId(source.distribution);
  if (bound !== null && bound !== input.hostId) {
    throw new SourceHostMismatchException(input.sourceId, bound, input.hostId);
  }
}

function assertLayoutVersion(subject: string, record: MaterializationStateRecord): void {
  if (record.layoutVersion < 2) {
    throw new LegacyLayoutUnsupportedException(subject);
  }
}

async function requireReadySourcePath(
  deps: ResolveSourceLocationDeps,
  input: ResolveSourceLocationInput,
): Promise<string> {
  const materialization = await deps.findMaterialization(input.orgId, input.sourceId, input.hostId);
  const projection = materialization
    ? null
    : await deps.findProjection(input.orgId, input.sourceId, input.hostId);
  const record: MaterializationStateRecord | null = materialization ?? projection;
  if (!record) {
    throw new SourceMaterializationAbsentException(input.sourceId, input.hostId);
  }
  assertLayoutVersion(`source ${input.sourceId} on host ${input.hostId}`, record);
  if (record.state === 'failed') {
    const cause =
      'lastError' in record
        ? (record.lastError ?? 'materialization failed')
        : (record.lastErrorCode ?? 'materialization failed');
    throw new SourceMaterializationFailedException(input.sourceId, input.hostId, cause);
  }
  if (record.state !== 'ready') {
    throw new SourceMaterializationAbsentException(input.sourceId, input.hostId);
  }
  const path = record.localPath?.trim() ?? '';
  if (!path) {
    throw new SourceMaterializationAbsentException(input.sourceId, input.hostId);
  }
  return path;
}

function resolveWorktreePath(
  worktree: RepositoryWorktree,
  input: ResolveSourceLocationInput,
): string {
  if (worktree.layoutVersion < 2) {
    throw new LegacyLayoutUnsupportedException(`worktree ${worktree.id}`);
  }
  if (worktree.hostId !== input.hostId) {
    throw new SourceHostMismatchException(input.sourceId, worktree.hostId, input.hostId);
  }
  if (worktree.state !== 'ready') {
    throw new WorktreeSourceNotReadyException(input.sourceId, input.hostId);
  }
  const path = worktree.path.trim();
  if (!path) {
    throw new WorktreeSourceNotReadyException(input.sourceId, input.hostId);
  }
  return path;
}

export async function resolveSourceLocation(
  deps: ResolveSourceLocationDeps,
  input: ResolveSourceLocationInput,
): Promise<ResolvedSourceLocation> {
  const source = await deps.findSource(input.orgId, input.sourceId);
  await assertLocalSourcePath(source, input, deps);
  const worktreeId = input.worktreeId?.trim();
  if (worktreeId) {
    const worktree = await deps.findWorktree(input.orgId, worktreeId);
    if (!worktree || worktree.sourceId !== input.sourceId) {
      throw new WorktreeNotFoundException(worktreeId);
    }
    const absoluteRoot = resolveWorktreePath(worktree, input);
    await requireReadySourcePath(deps, input);
    return {
      sourceId: input.sourceId,
      hostId: input.hostId,
      absoluteRoot,
      pathKind: 'worktree',
      worktreeId: worktree.id,
    };
  }
  const absoluteRoot = await requireReadySourcePath(deps, input);
  return {
    sourceId: input.sourceId,
    hostId: input.hostId,
    absoluteRoot,
    pathKind: 'source',
    worktreeId: null,
  };
}

export function materializedRootOf(materialization: {
  state: string;
  localPath: string | null;
}): string | null {
  if (materialization.state !== 'ready') {
    return null;
  }
  const path = materialization.localPath?.trim() ?? '';
  return path || null;
}
