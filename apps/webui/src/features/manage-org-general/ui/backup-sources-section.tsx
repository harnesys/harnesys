import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { hostsQuery } from '@/shared/api/hosts';
import {
  type SourceBackupSelection,
  sourceBackupQuery,
  sourceBackupQueryKey,
  updateSourceBackupSelection,
} from '@/shared/api/org-backup';
import { ensureWorkspace, listSourcesQuery, sourcesListQueryKey } from '@/shared/api/sources';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { SettingsErrorBanner, SettingsSection } from '@/shared/ui/settings-kit';
import { toast } from '@/shared/ui/toast';

interface BackupRowState {
  disabled: boolean;
  isDefault: boolean;
  missing: boolean;
}

function backupRowCopy(state: BackupRowState, reason: string): { label: string; tone: string } {
  if (state.disabled && !state.isDefault) {
    return { label: reason, tone: 'text-muted-foreground' };
  }
  if (state.missing) {
    return { label: 'Path not found, back up on the host', tone: 'text-status-warn' };
  }
  if (state.isDefault) {
    return { label: 'Always included', tone: 'text-muted-foreground' };
  }
  return { label: 'Included on this host', tone: 'text-muted-foreground' };
}

export function OrgBackupSources({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const backupQuery = useQuery(sourceBackupQuery(orgId));
  const sourcesQuery = useQuery(listSourcesQuery(orgId));
  const hostsQueryResult = useQuery(hostsQuery(orgId));
  const { data: hosts = [] } = hostsQueryResult;
  const sourceById = new Map(
    (sourcesQuery.data?.sources ?? []).map((source) => [source.id, source] as const),
  );
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const rows = backupQuery.data?.sources ?? [];
  const hostNameFor = (hostId: string | null): string => {
    if (!hostId) {
      return 'this machine';
    }
    const host = hosts.find((item) => item.node?.id === hostId || item.id === hostId);
    return host?.name ?? 'this host';
  };
  const effective = (row: SourceBackupSelection): boolean => overrides[row.sourceId] ?? row.include;
  const dirty = rows.some((row) => effective(row) !== row.include);
  const save = useMutation({
    mutationFn: () =>
      updateSourceBackupSelection(orgId, {
        sources: rows.map((row) => ({ sourceId: row.sourceId, include: effective(row) })),
      }),
    onSuccess: (result) => {
      queryClient.setQueryData(sourceBackupQueryKey(orgId), result);
      setOverrides({});
      void queryClient.invalidateQueries({ queryKey: sourceBackupQueryKey(orgId) });
      toast.add({ title: 'Backup selection saved' });
    },
    onError: (error: unknown) => {
      toast.add({
        title: error instanceof Error ? error.message : 'Could not save backup selection',
      });
    },
  });
  const retryWorkspace = useMutation({
    mutationFn: () => ensureWorkspace(orgId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: sourceBackupQueryKey(orgId) });
      void queryClient.invalidateQueries({ queryKey: sourcesListQueryKey(orgId) });
      toast.add({ title: 'Workspace repaired' });
    },
    onError: (error: unknown) => {
      toast.add({
        title: error instanceof Error ? error.message : 'Could not repair the default source',
      });
    },
  });
  return (
    <SettingsSection
      label="Backup sources"
      description="Choose which source roots and worktrees this host packs into the organization backup. Sources are packed from the fully materialized paths on the backup host."
      actions={
        dirty ? (
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={save.isPending}
              onClick={() => setOverrides({})}
            >
              Discard
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={save.isPending}
              data-testid="org-backup-sources-save"
              onClick={() => save.mutate()}
            >
              {save.isPending ? 'Saving...' : 'Save'}
            </Button>
          </div>
        ) : null
      }
      testId="org-general-backup-sources"
    >
      {backupQuery.isError ? (
        <SettingsErrorBanner
          message={
            backupQuery.error instanceof Error
              ? backupQuery.error.message
              : 'Could not load backup sources'
          }
          onRetry={() => void backupQuery.refetch()}
        />
      ) : null}
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/40 text-muted-foreground text-xs">
            <tr>
              <th className="px-3 py-2">Include</th>
              <th className="px-3 py-2">Source</th>
              <th className="px-3 py-2">Path</th>
              <th className="px-3 py-2">Host</th>
              <th className="px-3 py-2">Kind</th>
              <th className="px-3 py-2">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const source = sourceById.get(row.sourceId);
              const isDefaultSource = source?.isDefault === true;
              const ssh = source?.distribution.kind === 'ssh';
              const disabled = isDefaultSource || !row.availableHere;
              const missing = row.layoutStatus === 'missing' || row.path === null;
              const brokenWorkspace = isDefaultSource && !row.availableHere;
              const reason = ssh
                ? 'remote path — back up on the host'
                : `back up on ${hostNameFor(row.hostId)}`;
              const copy = brokenWorkspace
                ? { label: 'Default source is broken on this host', tone: 'text-status-warn' }
                : backupRowCopy({ disabled, isDefault: isDefaultSource, missing }, reason);
              return (
                <tr key={row.sourceId} className="border-t" data-testid="org-backup-source">
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      checked={isDefaultSource ? true : effective(row)}
                      disabled={disabled || backupQuery.isPending}
                      aria-label={`Include ${row.name} in backup`}
                      onChange={(event) => {
                        const checked = event.target.checked;
                        setOverrides((current) => ({ ...current, [row.sourceId]: checked }));
                      }}
                    />
                  </td>
                  <td className="px-3 py-2 font-medium">{row.name}</td>
                  <td className="max-w-56 px-3 py-2">
                    <span className="block break-all font-mono text-xs">
                      {row.path ?? 'Unavailable'}
                    </span>
                    {row.external ? (
                      <Badge variant="outline" className="mt-1">
                        external path
                      </Badge>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 text-xs">{hostNameFor(row.hostId)}</td>
                  <td className="px-3 py-2 text-xs capitalize">{row.kind}</td>
                  <td className="px-3 py-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className={copy.tone}>{copy.label}</span>
                      {brokenWorkspace ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={retryWorkspace.isPending}
                          data-testid="org-backup-workspace-retry"
                          onClick={() => retryWorkspace.mutate()}
                        >
                          {retryWorkspace.isPending ? 'Retrying...' : 'Retry'}
                        </Button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && !backupQuery.isPending ? (
              <tr>
                <td className="px-3 py-3 text-muted-foreground" colSpan={6}>
                  No sources to back up
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </SettingsSection>
  );
}
