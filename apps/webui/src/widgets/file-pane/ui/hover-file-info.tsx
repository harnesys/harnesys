import type { GitFileStatusMap, GitStatusBase } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { getActiveOrgId } from '@/shared/api/active-org';
import { statContentEntry } from '@/shared/api/content';
import {
  getGitFileStatus,
  getGitStatus,
  gitFileStatusQueryKey,
  gitStatusQueryKey,
} from '@/shared/api/git';
import { formatDateTime } from '@/shared/lib/format-clock';
import {
  fileTypeLabel,
  formatFileSize,
  gitStatusText,
  isExternalProjectPath,
  scopeLabelForPath,
} from '../model/hover-info';

interface HoverFileInfoProps {
  projectId: string;
  path: string;
  worktreeId?: string;
}

export function HoverFileInfo({ projectId, path, worktreeId }: HoverFileInfoProps) {
  const orgId = getActiveOrgId() ?? '';
  const timeZone = useOrgTimeZone();
  const statQuery = useQuery({
    queryKey: ['content-stat', orgId, projectId, path, worktreeId ?? ''],
    queryFn: () => statContentEntry(orgId, projectId, path, worktreeId),
    enabled: Boolean(orgId && projectId && path),
    staleTime: 30_000,
    retry: false,
  });
  const gitEnabled = Boolean(projectId && !worktreeId);
  const gitFileStatusQuery = useQuery({
    queryKey: gitFileStatusQueryKey(projectId),
    queryFn: () => getGitFileStatus(projectId),
    enabled: gitEnabled,
    staleTime: 30_000,
    retry: false,
  });
  const gitStatusQuery = useQuery({
    queryKey: gitStatusQueryKey(projectId),
    queryFn: () => getGitStatus(projectId),
    enabled: gitEnabled,
    staleTime: 30_000,
    retry: false,
  });
  const stat = statQuery.data;
  const gitFailed = gitFileStatusQuery.isError || gitStatusQuery.isError;
  const vcs = gitFailed
    ? null
    : resolveVcsStatus({
        path,
        map: gitFileStatusQuery.data?.map,
        status: gitStatusQuery.data,
        loading: gitFileStatusQuery.isPending || gitStatusQuery.isPending,
        enabled: gitEnabled,
      });
  const pendingText = statQuery.isError ? '—' : '…';
  const sizeText = stat ? formatFileSize(stat.size) : pendingText;
  const modifiedText = stat ? formatDateTime(stat.mtime, timeZone) : pendingText;
  return (
    <div className="flex flex-col gap-2.5" data-testid="hover-file-info">
      <div className="break-all font-mono text-foreground text-xs">{path}</div>
      {statQuery.isError ? (
        <div className="text-muted-foreground text-xs">File info is unavailable for this file.</div>
      ) : (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-xs">
          {vcs !== null ? <InfoRow label="VCS Status" value={vcs.text} tone={vcs.tone} /> : null}
          <InfoRow label="Scope" value={scopeLabelForPath(path)} />
          <InfoRow label="Size" value={sizeText} />
          <InfoRow label="Type" value={fileTypeLabel(path)} />
          <InfoRow label="Modified" value={modifiedText} />
        </dl>
      )}
    </div>
  );
}

function InfoRow({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}:</dt>
      <dd className={tone ?? 'text-foreground'}>{value}</dd>
    </>
  );
}

interface VcsStatusInput {
  path: string;
  map: GitFileStatusMap | undefined;
  status: GitStatusBase | undefined;
  loading: boolean;
  enabled: boolean;
}

function resolveVcsStatus(input: VcsStatusInput): { text: string; tone?: string } | null {
  if (!input.enabled) {
    return null;
  }
  if (input.map) {
    const direct = input.map[input.path];
    if (direct) {
      return { text: gitStatusText(direct), tone: vcsTone(direct) };
    }
  }
  if (input.loading) {
    return { text: '…' };
  }
  if (input.status && !input.status.isGit) {
    return { text: 'No VCS' };
  }
  if (isExternalProjectPath(input.path)) {
    return { text: 'Ignored', tone: 'text-status-warn' };
  }
  return { text: 'Clean', tone: 'text-status-ok' };
}

function vcsTone(status: string): string {
  switch (status) {
    case 'modified':
    case 'renamed':
      return 'text-status-info';
    case 'added':
    case 'staged':
      return 'text-status-ok';
    case 'untracked':
    case 'conflicted':
      return 'text-destructive';
    case 'ignored':
      return 'text-status-warn';
    default:
      return 'text-foreground';
  }
}
