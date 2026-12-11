import { Injectable } from '@harnesys/brix';
import type { MaterializationState } from '@harnesys/contracts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { RepositoryWorktreeState } from '../../domain/source/repository-worktree.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { assertNoPathOverlap, sourcePathKey } from '../../domain/source/source-path.ts';
import type {
  AssertSourcePathAvailableOptions,
  SourcePathEntry,
} from '../../domain/source/source-path-registry.port.ts';
import { SourcePathRegistryPort } from '../../domain/source/source-path-registry.port.ts';

@Injectable()
export class SourcePathRegistryAdapter extends SourcePathRegistryPort {
  constructor(
    private readonly materializations: SourceMaterializationPort,
    private readonly worktrees: RepositoryWorktreePort,
  ) {
    super();
  }

  async listPaths(orgId: string, hostId: string): Promise<SourcePathEntry[]> {
    const [records, projections, worktrees] = await Promise.all([
      this.materializations.listForHost(orgId, hostId),
      this.materializations.listProjectionsForHost(orgId, hostId),
      this.worktrees.listForOrgHost(orgId, hostId),
    ]);
    const entries = new Map<string, SourcePathEntry>();
    for (const record of records) {
      addSourceEntry(entries, {
        path: record.localPath,
        pathKey: record.pathKey,
        sourceId: record.sourceId,
        state: record.state,
      });
    }
    for (const record of projections) {
      addSourceEntry(entries, {
        path: record.localPath,
        pathKey: record.pathKey,
        sourceId: record.sourceId,
        state: record.state,
      });
    }
    for (const worktree of worktrees) {
      if (worktree.isPrimary) {
        continue;
      }
      const path = worktree.path.trim();
      if (!path) {
        continue;
      }
      entries.set(`worktree:${worktree.sourceId}:${worktree.pathKey}`, {
        path,
        pathKey: worktree.pathKey,
        kind: 'worktree',
        sourceId: worktree.sourceId,
        worktreeId: worktree.id,
        state: worktree.state,
      });
    }
    return [...entries.values()];
  }

  async assertAvailable(
    orgId: string,
    hostId: string,
    path: string,
    options?: AssertSourcePathAvailableOptions,
  ): Promise<void> {
    const entries = await this.listPaths(orgId, hostId);
    assertNoPathOverlap({ path, sourceId: options?.allowEqualSourceId ?? null }, entries);
  }
}

interface SourceEntryCandidate {
  path: string | null;
  pathKey: string | null;
  sourceId: string;
  state: MaterializationState | RepositoryWorktreeState;
}

function addSourceEntry(
  entries: Map<string, SourcePathEntry>,
  candidate: SourceEntryCandidate,
): void {
  const path = candidate.path?.trim() ?? '';
  if (!path) {
    return;
  }
  const pathKey = candidate.pathKey ?? sourcePathKey(path);
  entries.set(`source:${candidate.sourceId}:${pathKey}`, {
    path,
    pathKey,
    kind: 'source',
    sourceId: candidate.sourceId,
    worktreeId: null,
    state: candidate.state,
  });
}
