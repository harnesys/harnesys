import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { MaterializationEventsPort } from '../../domain/source/materialization-events.port.ts';
import type { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { RepositoryWorktree } from '../../domain/source/repository-worktree.ts';
import { LegacyLayoutUnsupportedException } from '../../domain/source/source.error.ts';
import type {
  MaterializationRecord,
  SourceMaterializationPort,
} from '../../domain/source/source-materialization.port.ts';
import { sourcePathKey } from '../../domain/source/source-path.ts';
import type { SourcePathOwnerPort } from '../../domain/source/source-path-owner.port.ts';
import type { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import type { SourceRegistryEventsPort } from '../../domain/source/source-registry-events.port.ts';
import type { WorktreeEventsPort } from '../../domain/source/worktree-events.port.ts';
import type { Placement } from './relocate-source-paths.ts';

export interface RelocateSourceResult {
  sourceId: string;
  path: string;
  worktrees: Array<{ worktreeId: string; path: string; state: string }>;
  repairError?: string;
}

interface RelocatePersistDeps {
  sources: SourceRegistryPort;
  materializations: SourceMaterializationPort;
  worktrees: RepositoryWorktreePort;
  transactions: OrgTransactionPort;
  pathOwners: SourcePathOwnerPort;
  materializationEvents: MaterializationEventsPort;
  worktreeEvents: WorktreeEventsPort;
  registryEvents: SourceRegistryEventsPort;
}

interface RelocatePersistInput {
  orgId: string;
  sourceId: string;
  hostId: string;
  newRoot: string;
  materialization: MaterializationRecord;
  placements: readonly Placement[];
  missing: readonly RepositoryWorktree[];
  fingerprintJson: string | null;
  repairError: string | null;
}

export async function persistRelocatedSource(
  deps: RelocatePersistDeps,
  input: RelocatePersistInput,
): Promise<RelocateSourceResult> {
  const now = new Date().toISOString();
  const failed = input.repairError !== null;
  if (!input.materialization.pathKey || !input.materialization.operationId) {
    throw new LegacyLayoutUnsupportedException(input.sourceId);
  }
  const projection = await deps.materializations.findProjection(
    input.orgId,
    input.sourceId,
    input.hostId,
  );
  await deps.transactions.runInTransaction(
    input.orgId,
    async () => {
      await deps.materializations.upsert({
        orgId: input.orgId,
        sourceId: input.sourceId,
        hostId: input.hostId,
        origin: input.materialization.origin,
        localPath: input.newRoot,
        pathKey: sourcePathKey(input.newRoot),
        layoutVersion: 2,
        operationId: input.materialization.operationId as string,
        state: input.materialization.state,
        lastError: input.materialization.lastError,
        revision: input.materialization.revision + 1,
        updatedAt: now,
        lastConflictPaths: input.materialization.lastConflictPaths,
        refreshRequired: input.materialization.refreshRequired,
      });
      await deps.materializations.upsertProjection({
        orgId: input.orgId,
        sourceId: input.sourceId,
        hostId: input.hostId,
        state: input.materialization.state,
        localPath: input.newRoot,
        pathKey: sourcePathKey(input.newRoot),
        layoutVersion: 2,
        operationId: input.materialization.operationId as string,
        revision: (projection?.revision ?? 0) + 1,
        lastConfirmedAt: now,
        lastErrorCode:
          input.materialization.state === 'ready' ? null : (projection?.lastErrorCode ?? null),
        lastConflictPaths: input.materialization.lastConflictPaths,
        refreshRequired: input.materialization.refreshRequired,
      });
      await deps.sources.updateFingerprint(input.orgId, input.sourceId, input.fingerprintJson);
      for (const entry of input.placements) {
        await deps.worktrees.upsert({
          ...entry.row,
          layoutVersion: 2,
          path: entry.path,
          pathKey: sourcePathKey(entry.path),
          state: failed ? 'failed' : entry.row.state,
          lastErrorCode: failed ? 'RELOCATE_WORKTREE_REPAIR_FAILED' : entry.row.lastErrorCode,
          updatedAt: now,
        });
      }
      for (const row of input.missing) {
        await deps.worktrees.setState(input.orgId, row.id, {
          state: 'failed',
          lastErrorCode: 'RELOCATE_MISSING_WORKTREE',
          updatedAt: now,
        });
      }
    },
    'relocate source',
  );
  deps.materializationEvents.emit({
    orgId: input.orgId,
    sourceId: input.sourceId,
    hostId: input.hostId,
  });
  for (const entry of input.placements) {
    deps.worktreeEvents.emit({
      orgId: input.orgId,
      worktreeId: entry.row.id,
      sourceId: input.sourceId,
      branch: entry.row.branch,
      issueId: entry.row.issueId,
      state: failed ? 'failed' : entry.row.state,
      lastErrorCode: failed ? 'RELOCATE_WORKTREE_REPAIR_FAILED' : entry.row.lastErrorCode,
    });
  }
  const newPathKey = sourcePathKey(input.newRoot);
  await deps.pathOwners.claim(newPathKey, input.orgId, input.sourceId, input.hostId);
  if (input.materialization.pathKey !== newPathKey) {
    await deps.pathOwners.release(input.materialization.pathKey, input.hostId);
  }
  deps.registryEvents.emit({ orgId: input.orgId, sourceId: input.sourceId });
  return {
    sourceId: input.sourceId,
    path: input.newRoot,
    worktrees: input.placements.map((entry) => ({
      worktreeId: entry.row.id,
      path: entry.path,
      state: failed ? 'failed' : entry.row.state,
    })),
    ...(input.repairError === null ? {} : { repairError: input.repairError }),
  };
}
