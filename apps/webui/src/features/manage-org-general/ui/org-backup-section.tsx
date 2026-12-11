import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useOrgStore } from '@/features/switch-org/org-context';
import { hostsQuery } from '@/shared/api/hosts';
import {
  type SourceBackupSelection,
  sourceBackupQuery,
  sourceBackupQueryKey,
  updateSourceBackupSelection,
} from '@/shared/api/org-backup';
import {
  downloadOrgBackup,
  downloadOrgDatabase,
  listOrgs,
  restoreOrgBackup,
} from '@/shared/api/orgs';
import { listSourcesQuery } from '@/shared/api/sources';
import { alert } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import {
  type DownloadProgress,
  DownloadProgressBar,
  downloadPhase,
  downloadPhaseLabel,
} from '@/shared/ui/download-progress';
import { SettingsErrorBanner, SettingsSection } from '@/shared/ui/settings-kit';
import { toast } from '@/shared/ui/toast';

export function OrgBackupSection({ orgId, orgName }: { orgId: string; orgName: string }) {
  return (
    <>
      <OrgBackupArchives orgId={orgId} orgName={orgName} />
      <OrgBackupSources orgId={orgId} />
    </>
  );
}

function OrgBackupArchives({ orgId, orgName }: { orgId: string; orgName: string }) {
  const { upsertOrg, setOrgs } = useOrgStore();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [backupProgress, setBackupProgress] = useState<DownloadProgress | null>(null);
  const [dbProgress, setDbProgress] = useState<DownloadProgress | null>(null);

  const downloadMutation = useMutation({
    mutationFn: () =>
      downloadOrgBackup(orgId, (receivedBytes, totalBytes) =>
        setBackupProgress({ receivedBytes, totalBytes }),
      ),
    onSuccess: () => {
      toast.add({ title: 'Backup downloaded' });
    },
    onError: (error: unknown) => {
      toast.add({
        title: error instanceof Error ? error.message : 'Could not create backup',
      });
    },
    onSettled: () => setBackupProgress(null),
  });

  const downloadDatabaseMutation = useMutation({
    mutationFn: () =>
      downloadOrgDatabase(orgId, (receivedBytes, totalBytes) =>
        setDbProgress({ receivedBytes, totalBytes }),
      ),
    onSuccess: () => {
      toast.add({ title: 'Database downloaded' });
    },
    onError: (error: unknown) => {
      toast.add({
        title: error instanceof Error ? error.message : 'Could not download database',
      });
    },
    onSettled: () => setDbProgress(null),
  });

  const restoreMutation = useMutation({
    mutationFn: (file: File) => restoreOrgBackup(file),
    onSuccess: (entry) => {
      upsertOrg(entry);
      void listOrgs().then((response) => setOrgs(response.orgs));
      toast.add({
        title: 'Organization restored',
        description: `${entry.name} is now available on this machine.`,
      });
    },
    onError: (error: unknown) => {
      toast.add({
        title: error instanceof Error ? error.message : 'Could not restore backup',
      });
    },
  });

  const restoring = restoreMutation.isPending;
  const backupLabel = downloadPhaseLabel(
    downloadPhase(downloadMutation.isPending, backupProgress),
    'Download backup',
  );
  const databaseLabel = downloadPhaseLabel(
    downloadPhase(downloadDatabaseMutation.isPending, dbProgress),
    'Download database',
  );
  const downloading = downloadMutation.isPending;
  const downloadingDatabase = downloadDatabaseMutation.isPending;

  const onFilePicked = (file: File | undefined) => {
    const input = fileInputRef.current;
    if (input) {
      input.value = '';
    }
    if (!file) {
      return;
    }
    void alert
      .confirm({
        title: `Restore “${orgName}”?`,
        description:
          'The archive is restored as a new organization on this machine with its original id and name. The id must be free; if the organization already exists here, delete or rename it first.',
        confirmText: 'Restore',
        testId: 'org-backup-restore-dialog',
      })
      .then((confirmed) => {
        if (confirmed) {
          restoreMutation.mutate(file);
        }
      });
  };

  return (
    <SettingsSection
      label="Backup & restore"
      description="Download a full archive of this organization's database and files, or just the SQLite database file. Restoring creates a new local copy; secrets stay encrypted with this machine's master key, so restoring on another machine requires the same master.key."
      testId="org-general-backup"
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={downloading}
            aria-busy={downloading}
            data-testid="org-general-backup-download"
            onClick={() => downloadMutation.mutate()}
          >
            {backupLabel}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={downloadingDatabase}
            aria-busy={downloadingDatabase}
            data-testid="org-general-database-download"
            onClick={() => downloadDatabaseMutation.mutate()}
          >
            {databaseLabel}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={restoring}
            data-testid="org-general-backup-restore"
            onClick={() => fileInputRef.current?.click()}
          >
            {restoring ? 'Restoring...' : 'Restore from archive'}
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".tar.gz,.tgz,application/gzip"
            className="hidden"
            aria-label="Organization backup archive"
            data-testid="org-general-backup-file"
            onChange={(event) => onFilePicked(event.target.files?.[0])}
          />
        </div>
        {backupProgress ? (
          <DownloadProgressBar label="Downloading backup" progress={backupProgress} />
        ) : null}
        {dbProgress ? (
          <DownloadProgressBar label="Downloading database" progress={dbProgress} />
        ) : null}
      </div>
    </SettingsSection>
  );
}

interface BackupRowState {
  disabled: boolean;
  workspace: boolean;
  missing: boolean;
}

function backupRowCopy(state: BackupRowState, reason: string): { label: string; tone: string } {
  if (state.disabled && !state.workspace) {
    return { label: reason, tone: 'text-muted-foreground' };
  }
  if (state.missing) {
    return { label: 'Path not found, back up on the host', tone: 'text-status-warn' };
  }
  if (state.workspace) {
    return { label: 'Always included', tone: 'text-muted-foreground' };
  }
  return { label: 'Included on this host', tone: 'text-muted-foreground' };
}

function OrgBackupSources({ orgId }: { orgId: string }) {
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
              const workspace = source?.managed === true;
              const ssh = source?.distribution.kind === 'ssh';
              const disabled = workspace || !row.availableHere;
              const missing = row.layoutStatus === 'missing' || row.path === null;
              const reason = ssh
                ? 'remote path — back up on the host'
                : `back up on ${hostNameFor(row.hostId)}`;
              const copy = backupRowCopy({ disabled, workspace, missing }, reason);
              return (
                <tr key={row.sourceId} className="border-t" data-testid="org-backup-source">
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      checked={workspace ? true : effective(row)}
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
                  </td>
                  <td className="px-3 py-2 text-xs">{hostNameFor(row.hostId)}</td>
                  <td className="px-3 py-2 text-xs capitalize">{row.kind}</td>
                  <td className="px-3 py-2 text-xs">
                    <span className={copy.tone}>{copy.label}</span>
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
