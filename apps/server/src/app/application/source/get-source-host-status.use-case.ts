import { Injectable } from '@harnesys/brix';
import type {
  SourceHostNodeStatus,
  SourceHostStatus,
  SourceHostStatusResponse,
} from '@harnesys/contracts';
import { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceNotFoundException } from '../../domain/source/source.error.ts';
import {
  type MaterializationStatusView,
  mergeSourceHostStatus,
} from '../../domain/source/source-host-status.ts';
import type {
  MaterializationProjectionRecord,
  MaterializationRecord,
} from '../../domain/source/source-materialization.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { type SourceRecord, SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { isSourceVisibleToSurface } from '../../domain/source/ui-visibility.policy.ts';
import { sourceHostAvailability } from '../../domain/source/vcs-capability.ts';

export interface GetSourceHostStatusInput {
  orgId: string;
  sourceId: string;
  surfaceHostId: string | null;
}

interface HostPathView {
  path: string | null;
  defaultWorktreeId: string | null;
}

@Injectable()
export class GetSourceHostStatusUseCase {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly hub: FleetHubPort,
    private readonly connections: HostConnectionRepositoryPort,
  ) {}

  async execute(input: GetSourceHostStatusInput): Promise<SourceHostStatusResponse> {
    const row = await this.sources.findById(input.orgId, input.sourceId);
    if (!row || !isSourceVisibleToSurface(row, input.surfaceHostId)) {
      throw new SourceNotFoundException(input.sourceId);
    }
    if (row.distribution.kind === 'ssh') {
      return {
        statuses: [
          await this.sshHostStatus(
            input.orgId,
            row.distribution.connectionId,
            row.distribution.remotePath,
          ),
        ],
      };
    }
    const { presence, views, paths } = await this.collectHostViews(input);
    const hostIdSet = collectHostIds(row, presence, views);
    const statuses: SourceHostStatus[] = [...hostIdSet].sort().map((hostId) => {
      const nodeStatus: SourceHostNodeStatus = presence.get(hostId) ?? 'offline';
      const merged = mergeSourceHostStatus(hostId, nodeStatus, views.get(hostId) ?? null);
      return {
        ...merged,
        path: paths.get(hostId)?.path ?? null,
        availabilityReason: sourceHostAvailability(row, hostId).reason,
      };
    });
    return { statuses };
  }

  private async collectHostViews(input: GetSourceHostStatusInput): Promise<{
    presence: Map<string, SourceHostNodeStatus>;
    views: Map<string, MaterializationStatusView>;
    paths: Map<string, HostPathView>;
  }> {
    const presence = new Map(
      (await this.hub.listPresence(input.orgId)).map((node) => [node.id, node.status] as const),
    );
    const primaries = new Map<string, string>();
    for (const worktree of await this.worktrees.listForSource(input.orgId, input.sourceId)) {
      if (worktree.isPrimary && worktree.layoutVersion >= 2) {
        primaries.set(worktree.hostId, worktree.id);
      }
    }
    const projections = await this.materializations.listProjectionsForSource(
      input.orgId,
      input.sourceId,
    );
    const locals = await this.materializations.listForSource(input.orgId, input.sourceId);
    const views = new Map<string, MaterializationStatusView>();
    const paths = new Map<string, HostPathView>();
    for (const local of locals) {
      const defaultWorktreeId = primaries.get(local.hostId) ?? null;
      views.set(local.hostId, localView(local, defaultWorktreeId));
      paths.set(local.hostId, {
        path: local.layoutVersion >= 2 ? local.localPath : null,
        defaultWorktreeId,
      });
    }
    for (const projection of projections) {
      const prior = views.get(projection.hostId);
      const defaultWorktreeId = primaries.get(projection.hostId) ?? null;
      views.set(
        projection.hostId,
        projectionView(projection, prior?.defaultWorktreeId ?? null, defaultWorktreeId),
      );
      paths.set(projection.hostId, {
        path: (projection.layoutVersion ?? 1) >= 2 ? projection.localPath : null,
        defaultWorktreeId,
      });
    }
    return { presence, views, paths };
  }

  private async sshHostStatus(
    orgId: string,
    connectionId: string,
    remotePath: string,
  ): Promise<SourceHostStatus> {
    const connection = await this.connections.findById(orgId, connectionId);
    const status = connection?.status;
    return {
      hostId: connectionId,
      nodeStatus: status?.state === 'connected' ? 'online' : 'offline',
      materialization: 'ready',
      lastConfirmedAt: status?.checkedAt ?? null,
      errorCode: status?.code ?? null,
      stale: false,
      path: remotePath,
      defaultWorktreeId: null,
      lastConflictPaths: [],
      refreshRequired: false,
    };
  }
}

function localView(
  local: MaterializationRecord,
  defaultWorktreeId: string | null,
): MaterializationStatusView {
  return {
    state: local.state,
    lastConfirmedAt: local.updatedAt,
    errorCode: local.lastError,
    path: local.layoutVersion >= 2 ? local.localPath : null,
    defaultWorktreeId,
    lastConflictPaths: local.lastConflictPaths,
    refreshRequired: local.refreshRequired,
  };
}

function projectionView(
  projection: MaterializationProjectionRecord,
  priorDefaultWorktreeId: string | null,
  defaultWorktreeId: string | null,
): MaterializationStatusView {
  return {
    state: projection.state,
    lastConfirmedAt: projection.lastConfirmedAt,
    errorCode: projection.lastErrorCode,
    path: (projection.layoutVersion ?? 1) >= 2 ? projection.localPath : null,
    defaultWorktreeId: priorDefaultWorktreeId ?? defaultWorktreeId,
    lastConflictPaths: projection.lastConflictPaths,
    refreshRequired: projection.refreshRequired,
  };
}

function collectHostIds(
  row: SourceRecord,
  presence: ReadonlyMap<string, SourceHostNodeStatus>,
  views: ReadonlyMap<string, MaterializationStatusView>,
): Set<string> {
  const hostIds = new Set<string>();
  if (row.distribution.kind === 'host-bound') {
    hostIds.add(row.distribution.hostId);
  }
  for (const hostId of row.availability.hostIds) {
    hostIds.add(hostId);
  }
  for (const hostId of presence.keys()) {
    hostIds.add(hostId);
  }
  for (const hostId of views.keys()) {
    hostIds.add(hostId);
  }
  return hostIds;
}
