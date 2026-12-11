import { Injectable } from '@harnesys/brix';
import type { MaterializationState } from '@harnesys/contracts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { RepositoryWorktreeState } from '../../domain/source/repository-worktree.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { type SourceRecord, SourceRegistryPort } from '../../domain/source/source-registry.port.ts';

export type SourcePathState = MaterializationState | 'legacy';

export interface SourcePathViewRecord {
  path: string | null;
  pathKind: 'local' | 'remote' | null;
  state: SourcePathState | null;
  primaryWorktreeId: string | null;
  primaryWorktreeState: RepositoryWorktreeState | null;
}

const EMPTY_VIEW: SourcePathViewRecord = {
  path: null,
  pathKind: null,
  state: null,
  primaryWorktreeId: null,
  primaryWorktreeState: null,
};

@Injectable()
export class SourcePathView {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly worktrees: RepositoryWorktreePort,
  ) {}

  async view(
    orgId: string,
    sourceId: string,
    surfaceHostId: string | null,
  ): Promise<SourcePathViewRecord> {
    const row = await this.sources.findById(orgId, sourceId);
    return await this.viewFor(orgId, row, surfaceHostId);
  }

  async viewMany(
    orgId: string,
    sourceIds: readonly string[],
    surfaceHostId: string | null,
  ): Promise<Map<string, SourcePathViewRecord>> {
    const rows = await this.sources.list(orgId);
    const byId = new Map(rows.map((row) => [row.id, row] as const));
    const result = new Map<string, SourcePathViewRecord>();
    await Promise.all(
      [...new Set(sourceIds)].map(async (sourceId) => {
        result.set(sourceId, await this.viewFor(orgId, byId.get(sourceId) ?? null, surfaceHostId));
      }),
    );
    return result;
  }

  private async viewFor(
    orgId: string,
    row: SourceRecord | null,
    surfaceHostId: string | null,
  ): Promise<SourcePathViewRecord> {
    if (!row) {
      return EMPTY_VIEW;
    }
    if (row.distribution.kind === 'ssh') {
      return {
        path: row.distribution.remotePath,
        pathKind: 'remote',
        state: 'ready',
        primaryWorktreeId: null,
        primaryWorktreeState: null,
      };
    }
    if (!surfaceHostId) {
      return EMPTY_VIEW;
    }
    const materialization = await this.materializations.find(orgId, row.id, surfaceHostId);
    const projection =
      materialization === null
        ? await this.materializations.findProjection(orgId, row.id, surfaceHostId)
        : null;
    const record = materialization ?? projection;
    if (!record) {
      return EMPTY_VIEW;
    }
    const primary = await this.worktrees.findPrimary(orgId, row.id, surfaceHostId);
    if ((record.layoutVersion ?? 1) < 2) {
      return {
        path: null,
        pathKind: null,
        state: 'legacy',
        primaryWorktreeId: primary?.id ?? null,
        primaryWorktreeState: primary?.state ?? null,
      };
    }
    return {
      path: record.localPath ?? null,
      pathKind: record.localPath ? 'local' : null,
      state: record.state,
      primaryWorktreeId: primary?.id ?? null,
      primaryWorktreeState: primary?.state ?? null,
    };
  }
}
