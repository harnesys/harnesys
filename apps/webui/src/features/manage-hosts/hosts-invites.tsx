import type { ActiveInvite } from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CopyIcon, PlusIcon } from 'lucide-react';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { revokeInvite } from '@/shared/api/fleet';
import { formatDateTime } from '@/shared/lib/format-clock';
import { Button } from '@/shared/ui/button';
import { RowListSkeleton, SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { SettingsPanel } from '@/shared/ui/settings-page';
import { toast } from '@/shared/ui/toast';
import { hostInvitesQuery, hostInvitesQueryKey, joinCardText } from './invites-query';

const ROW_GRID = 'grid grid-cols-[minmax(0,1.2fr)_8rem_minmax(0,1fr)_auto] items-center gap-4 px-4';

interface HostsInvitesProps {
  orgId: string;
  relayUrl: string | null;
  onIssue: () => void;
}

export function HostsInvites({ orgId, relayUrl, onIssue }: HostsInvitesProps) {
  const queryClient = useQueryClient();
  const timeZone = useOrgTimeZone();
  const invites = useQuery(hostInvitesQuery(orgId));
  const revoke = useMutation({
    mutationFn: (invite: ActiveInvite) => revokeInvite(orgId, invite.inviteId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: hostInvitesQueryKey(orgId) }),
    onError: (err: Error) => {
      toast.add({ title: err.message || 'Could not revoke the invite' });
    },
  });
  const items = invites.data ?? [];

  if (invites.isSuccess && items.length === 0) {
    return null;
  }

  const copyCard = (invite: ActiveInvite) => {
    void navigator.clipboard
      .writeText(
        joinCardText({
          relayUrl: relayUrl ?? window.location.origin.replace(/\/$/, ''),
          orgId,
          code: invite.code,
        }),
      )
      .then(() => toast.add({ title: 'Join card copied', description: invite.nodeName }));
  };

  return (
    <SettingsPanel
      title="Worker invites"
      count={invites.isSuccess ? items.length : undefined}
      description="One-time codes that let another machine join this organization. A code disappears once it is used."
      testId="hosts-invites"
      actions={
        <Button variant="ghost" size="sm" onClick={onIssue} data-testid="hosts-invites-issue">
          <PlusIcon />
          Issue invite
        </Button>
      }
    >
      {invites.isError ? (
        <div className="p-3">
          <SettingsErrorBanner
            message={
              invites.error instanceof Error ? invites.error.message : 'Could not load invites'
            }
            onRetry={() => void invites.refetch()}
            testId="hosts-invites-error"
          />
        </div>
      ) : null}
      {invites.isPending ? <RowListSkeleton rows={2} /> : null}
      {items.length > 0 ? (
        <div className="flex flex-col divide-y divide-border/20" data-testid="hosts-invites-table">
          <div
            className={`${ROW_GRID} h-8 font-medium text-[11px] text-muted-foreground uppercase tracking-wide`}
          >
            <span>Worker</span>
            <span>Code</span>
            <span>Expires</span>
            <span className="w-28" />
          </div>
          {items.map((invite) => (
            <div
              key={invite.inviteId}
              className={`${ROW_GRID} py-2.5`}
              data-testid={`hosts-invite-${invite.inviteId}`}
            >
              <span className="truncate font-medium text-sm">{invite.nodeName}</span>
              <span className="font-mono text-sm tracking-[0.18em]">{invite.code}</span>
              <span className="truncate text-muted-foreground text-xs tabular-nums">
                {formatDateTime(invite.expiresAt, timeZone)}
              </span>
              <span className="flex w-28 justify-end gap-1">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Copy join card for ${invite.nodeName}`}
                  className="text-muted-foreground"
                  onClick={() => copyCard(invite)}
                >
                  <CopyIcon />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-muted-foreground"
                  disabled={revoke.isPending}
                  onClick={() => revoke.mutate(invite)}
                  data-testid={`hosts-invite-revoke-${invite.inviteId}`}
                >
                  Revoke
                </Button>
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </SettingsPanel>
  );
}
