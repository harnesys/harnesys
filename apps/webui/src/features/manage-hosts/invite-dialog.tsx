import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { issueInvite } from '@/shared/api/fleet';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { dialog } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import { DialogFooter } from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { hostInvitesQueryKey, joinCardText } from './invites-query';

interface InviteDialogData {
  orgId: string;
  relayUrl: string | null;
}

interface IssuedInviteCard {
  code: string;
  relayUrl: string;
  orgId: string;
}

export function openInviteWorkerDialog(data: InviteDialogData): Promise<boolean | null> {
  return dialog.open<boolean, InviteDialogData>(InviteWorkerDialog, {
    title: 'Invite a worker',
    description:
      'Issue a one-time code, then join from the other machine. Active codes are listed on the Hosts page.',
    data,
    className: 'sm:max-w-lg',
    testId: 'hosts-invite-dialog',
  });
}

function InviteWorkerDialog({ onResolve, data }: DialogComponentProps<boolean, InviteDialogData>) {
  const orgId = data?.orgId ?? '';
  const queryClient = useQueryClient();
  const invitesKey = hostInvitesQueryKey(orgId);
  const [nodeName, setNodeName] = useState('worker');
  const [issued, setIssued] = useState<IssuedInviteCard | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const issue = async () => {
    if (!orgId || !nodeName.trim()) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await issueInvite(orgId, { nodeName: nodeName.trim() });
      const relayUrl =
        result.relayUrlHint?.trim() || data?.relayUrl || window.location.origin.replace(/\/$/, '');
      setIssued({ code: result.code, relayUrl, orgId });
      await queryClient.invalidateQueries({ queryKey: invitesKey });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not issue an invite');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {error ? <SettingsErrorBanner message={error} testId="hosts-invite-error" /> : null}

      <div className="flex items-end gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <label htmlFor="hosts-invite-name" className="font-medium text-sm">
            Worker name
          </label>
          <Input
            id="hosts-invite-name"
            value={nodeName}
            placeholder="MacBook"
            data-testid="hosts-invite-name"
            onChange={(event) => setNodeName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void issue();
              }
            }}
          />
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={busy || nodeName.trim().length === 0}
          onClick={() => void issue()}
          data-testid="hosts-invite-issue"
        >
          Issue invite
        </Button>
      </div>

      {issued ? (
        <div
          className="flex flex-col gap-3 rounded-lg border border-status-ok/30 bg-status-ok/5 p-3"
          data-testid="hosts-invite-issued"
        >
          <div className="flex items-center gap-2">
            <RowChip tone="ok">ready</RowChip>
            <p className="text-sm">
              Open Join organization on the other machine and paste these values.
            </p>
          </div>
          <dl className="grid gap-1.5 rounded-md border bg-background p-3 font-mono text-xs">
            <InviteField label="Relay URL" value={issued.relayUrl} />
            <InviteField label="Org ID" value={issued.orgId} />
            <InviteField label="Code" value={issued.code} highlight />
          </dl>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-fit"
            onClick={() => {
              void navigator.clipboard.writeText(joinCardText(issued));
            }}
            data-testid="hosts-invite-copy"
          >
            Copy join card
          </Button>
        </div>
      ) : null}

      <DialogFooter>
        <Button type="button" onClick={() => onResolve?.(true)} data-testid="hosts-invite-done">
          Done
        </Button>
      </DialogFooter>
    </>
  );
}

function InviteField({
  label,
  value,
  highlight = false,
}: {
  label: string;
  value: string;
  highlight?: boolean;
}) {
  return (
    <div className="grid gap-0.5 sm:grid-cols-[6rem_minmax(0,1fr)] sm:gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={`min-w-0 break-all ${highlight ? 'font-medium text-foreground' : ''}`}>
        {value}
      </dd>
    </div>
  );
}
