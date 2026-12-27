import type { HostView, RepositoryWorktree } from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { openPrepareSourceDialog } from '@/features/attach-source';
import { openRelocateSourceDialog } from '@/features/relocate-source';
import { fleetNodesQuery, hostsQuery } from '@/shared/api';
import { refreshOrgAddonSource } from '@/shared/api/addon-sources';
import {
  listRepositoryWorktrees,
  repositoryWorktreesQueryKey,
} from '@/shared/api/repository-worktrees';
import {
  listSources,
  refreshGitSource,
  sourceHostStatusQuery,
  sourceHostStatusQueryKey,
  updateSourceAvailability,
} from '@/shared/api/sources';
import { useLiveHostStatus } from '../model/use-live-host-status';
import { availabilityActionError, HostStatusRow } from './source-host-status-row';

interface SourceHostStatusMatrixProps {
  orgId: string;
  sourceId: string;
  hasRemote: boolean;
  originHostId: string | null;
}

function showCloneHint(isMirrored: boolean, supportsGit: boolean): boolean {
  return !isMirrored && supportsGit;
}

function primaryWorktreeLabel(primary: RepositoryWorktree | undefined): string | null {
  return primary ? `${primary.branch} · ${primary.path}` : null;
}

function allowedHintFor(supportsGit: boolean): string {
  return supportsGit
    ? 'Add a git remote to allow other hosts'
    : 'Availability does not apply to this source';
}

export function SourceHostStatusMatrix({
  orgId,
  sourceId,
  hasRemote,
  originHostId,
}: SourceHostStatusMatrixProps) {
  const queryClient = useQueryClient();
  const statusQuery = useQuery(sourceHostStatusQuery(orgId, sourceId));
  const sourcesQuery = useQuery({
    queryKey: ['sources', orgId],
    queryFn: () => listSources(orgId),
    enabled: Boolean(orgId),
  });
  const source = sourcesQuery.data?.sources.find((item) => item.id === sourceId) ?? null;
  const allowlist = source?.availability.hostIds ?? [];
  const { data: nodes = [] } = useQuery(fleetNodesQuery);
  const { data: hosts = [] } = useQuery({
    ...hostsQuery(orgId),
    enabled: Boolean(orgId) && source?.distribution.kind === 'ssh',
  });
  const worktreesQuery = useQuery({
    queryKey: repositoryWorktreesQueryKey(orgId, sourceId),
    queryFn: () => listRepositoryWorktrees(orgId, sourceId),
    enabled: Boolean(orgId && sourceId && source?.capabilities.git === true),
  });
  const sshHostByConnection = new Map<string, HostView>();
  for (const host of hosts) {
    if (host.kind === 'ssh' && host.connection !== undefined) {
      sshHostByConnection.set(host.connection.id, host);
    }
  }
  const live = useLiveHostStatus(orgId, sourceId);
  const refreshMutation = useMutation({
    mutationFn: async (hostId: string): Promise<{ conflicts?: string[] } | undefined> => {
      const distribution = source?.distribution;
      if (distribution?.kind === 'addon-cloud') {
        return refreshOrgAddonSource(orgId, distribution.addonId, sourceId);
      }
      await refreshGitSource(orgId, sourceId, hostId);
      return undefined;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: sourceHostStatusQueryKey(orgId, sourceId) });
    },
  });
  const availabilityMutation = useMutation({
    mutationFn: (hostIds: string[]) => updateSourceAvailability(orgId, sourceId, hostIds),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['sources', orgId] });
      void queryClient.invalidateQueries({ queryKey: sourceHostStatusQueryKey(orgId, sourceId) });
    },
  });
  const isMirrored = source?.distribution.kind === 'addon-cloud';
  const supportsGit = source?.capabilities.git === true;
  const prepareEnabled = supportsGit && (isMirrored || hasRemote);

  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const statuses = statusQuery.data?.statuses ?? [];
  const sourceName = source?.name ?? 'Unavailable';
  const relocateTarget = source
    ? {
        id: source.id,
        name: source.name,
        path: source.path,
        pathKind: source.pathKind,
        distributionKind: source.distribution.kind,
        hasGit: source.vcs !== null,
        ...(source.distribution.kind === 'host-bound'
          ? { hostId: source.distribution.hostId }
          : {}),
        ...(source.distribution.kind === 'ssh'
          ? { connectionId: source.distribution.connectionId }
          : {}),
      }
    : null;

  return (
    <section className="flex flex-col gap-3" data-testid="source-host-status-matrix">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-medium text-sm">Availability by node</h2>
        <span className="text-muted-foreground text-xs">{live ? 'Live' : 'Reconnect pending'}</span>
      </div>
      {showCloneHint(isMirrored, supportsGit) ? (
        <p className="text-muted-foreground text-xs">
          The origin host is always allowed. Other hosts can clone only when a git remote is set —
          toggle them in the Allowed column.
        </p>
      ) : null}
      {isMirrored ? (
        <p className="text-muted-foreground text-xs">
          Mirrored copies follow the add-on that serves the source. Refresh pulls provider changes;
          conflicts keep both versions.
        </p>
      ) : null}
      {statusQuery.isError ? (
        <p className="text-destructive text-xs">
          {statusQuery.error instanceof Error
            ? statusQuery.error.message
            : 'Failed to load host status'}
        </p>
      ) : null}
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/40 text-muted-foreground text-xs">
            <tr>
              <th className="px-3 py-2">Source</th>
              <th className="px-3 py-2">Path</th>
              <th className="px-3 py-2">Host</th>
              <th className="px-3 py-2">State</th>
              <th className="px-3 py-2">Primary worktree</th>
              <th className="px-3 py-2">Confirmed</th>
              <th className="px-3 py-2">Detail</th>
              <th className="px-3 py-2">Allowed</th>
              <th className="px-3 py-2">Actions</th>
            </tr>
          </thead>
          <tbody>
            {statuses.map((row) => {
              const sshHost = sshHostByConnection.get(row.hostId);
              const primary = worktreesQuery.data?.worktrees.find(
                (worktree) => worktree.hostId === row.hostId && worktree.isPrimary,
              );
              return (
                <HostStatusRow
                  key={row.hostId}
                  row={row}
                  sourceName={sourceName}
                  node={nodeById.get(row.hostId)}
                  hostName={sshHost?.name}
                  hostRole={sshHost ? 'SSH connection' : undefined}
                  primaryWorktree={primaryWorktreeLabel(primary)}
                  isMirrored={isMirrored}
                  prepareEnabled={prepareEnabled}
                  canRelocate={relocateTarget !== null}
                  isOrigin={row.hostId === originHostId}
                  canAllow={prepareEnabled}
                  allowed={allowlist.includes(row.hostId)}
                  allowedHint={allowedHintFor(supportsGit)}
                  allowBusy={
                    availabilityMutation.isPending &&
                    availabilityMutation.variables?.includes(row.hostId) === true
                  }
                  onToggleAllowed={(next) => {
                    const nextIds = next
                      ? [...allowlist, row.hostId]
                      : allowlist.filter((id) => id !== row.hostId);
                    availabilityMutation.mutate(nextIds);
                  }}
                  preparing={false}
                  refreshing={refreshMutation.isPending && refreshMutation.variables === row.hostId}
                  onPrepare={
                    prepareEnabled
                      ? () => {
                          void openPrepareSourceDialog({
                            orgId,
                            sourceId,
                            sourceName,
                            hostId: row.hostId,
                            hostName: sshHost?.name ?? nodeById.get(row.hostId)?.name,
                          });
                        }
                      : undefined
                  }
                  onRelocate={
                    relocateTarget
                      ? () => {
                          void openRelocateSourceDialog(relocateTarget, orgId, row.hostId);
                        }
                      : undefined
                  }
                  actionError={availabilityActionError({
                    prepare: { isError: false, error: null },
                    refresh: refreshMutation,
                    availability: availabilityMutation,
                    hostId: row.hostId,
                  })}
                />
              );
            })}
            {statuses.length === 0 && !statusQuery.isPending ? (
              <tr>
                <td className="px-3 py-3 text-muted-foreground" colSpan={9}>
                  No node materialization known yet
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}
