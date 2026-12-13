import type { GuardRelease } from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { guardReleasesQuery, revokeGuardRelease } from '@/shared/api';
import { formatDateTime } from '@/shared/lib/format-clock';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { SettingsEmpty, SettingsSection } from '@/shared/ui/settings-kit';
import { LABEL_TEXT, SEAM_LABELS } from '../model/guard-findings-labels';

export function GuardReleasesPanel({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const releases = useQuery(guardReleasesQuery(orgId));
  const revoke = useMutation({
    mutationFn: (contentHash: string) => revokeGuardRelease(orgId, contentHash),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['content-guard', orgId] });
    },
  });
  const rows = releases.data?.releases ?? [];

  return (
    <SettingsSection
      label="Released content"
      description="Content a person allowed past quarantine, keyed by content hash. Removing an entry quarantines the next identical scan again."
      testId="content-guard-releases"
    >
      {rows.length === 0 ? (
        <SettingsEmpty
          title="Nothing is released"
          description="Release a quarantined finding and it appears here, so it can be revoked after the finding itself ages out."
          testId="content-guard-releases-empty"
        />
      ) : (
        <ReleasesTable
          rows={rows}
          pending={revoke.isPending}
          onRevoke={(hash) => revoke.mutate(hash)}
        />
      )}
    </SettingsSection>
  );
}

function ReleasesTable({
  rows,
  pending,
  onRevoke,
}: {
  rows: readonly GuardRelease[];
  pending: boolean;
  onRevoke: (contentHash: string) => void;
}) {
  const timeZone = useOrgTimeZone();
  return (
    <div className="overflow-hidden rounded-lg border" data-testid="content-guard-releases-table">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[40rem] text-sm">
          <thead>
            <tr className="border-b bg-muted/40 text-left text-[11px] text-muted-foreground uppercase tracking-wide">
              <th className="w-40 px-3 py-2 font-medium">Released</th>
              <th className="px-3 py-2 font-medium">Where</th>
              <th className="w-44 px-3 py-2 font-medium">Verdict</th>
              <th className="w-36 px-3 py-2 font-medium">By</th>
              <th className="w-36 px-3 py-2 font-medium" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.contentHash}
                className="border-b transition-colors last:border-b-0 hover:bg-muted/30"
                data-testid="content-guard-release-row"
              >
                <td className="whitespace-nowrap px-3 py-2 align-top font-mono text-xs">
                  {formatDateTime(row.releasedAt, timeZone)}
                </td>
                <td className="px-3 py-2 align-top text-xs">
                  {row.seam === null ? '—' : SEAM_LABELS[row.seam]}
                  {row.tool === null ? '' : ` · ${row.tool}`}
                </td>
                <td className="px-3 py-2 align-top">
                  <div className="flex flex-col leading-tight">
                    <span className="text-xs">
                      {row.label === null ? '—' : LABEL_TEXT[row.label]}
                    </span>
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      {row.score === null ? 'no score' : `${Math.round(row.score * 100)}%`}
                    </span>
                  </div>
                </td>
                <td className="px-3 py-2 align-top font-mono text-[11px] text-muted-foreground">
                  {row.releasedBy === null ? '—' : row.releasedBy.slice(0, 8)}
                </td>
                <td className="py-2 pr-3 pl-3 text-right align-top">
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={pending}
                    onClick={() => onRevoke(row.contentHash)}
                  >
                    Re-quarantine
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center gap-2 border-t px-3 py-2 text-[11px] text-muted-foreground">
        <Badge variant="secondary" className="font-normal">
          {rows.length}
        </Badge>
        active releases
      </div>
    </div>
  );
}
