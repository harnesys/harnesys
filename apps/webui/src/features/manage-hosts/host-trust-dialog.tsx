import type { HostKeyEntry, HostView } from '@harnesys/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCwIcon, ShieldCheckIcon } from 'lucide-react';
import { useState } from 'react';
import { hostsQueryKey, scanHostKeys, trustHostKey } from '@/shared/api/hosts';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { dialog } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import { Checkbox } from '@/shared/ui/checkbox';
import { DialogFooter } from '@/shared/ui/dialog';
import { RowListSkeleton, SettingsErrorBanner } from '@/shared/ui/settings-kit';

export interface HostTrustDialogData {
  orgId: string;
  host: HostView;
}

export function openHostTrustDialog(data: HostTrustDialogData): Promise<boolean | null> {
  return dialog.open<boolean, HostTrustDialogData>(HostTrustDialog, {
    title: `Trust the new key of ${data.host.name}`,
    description: 'The host presented a different key. Verify the fingerprint before trusting it.',
    data,
    className: 'sm:max-w-lg',
    testId: 'host-trust-dialog',
  });
}

function HostTrustDialog({ onResolve, data }: DialogComponentProps<boolean, HostTrustDialogData>) {
  const orgId = data?.orgId ?? '';
  const host = data?.host;
  const connection = host?.connection;
  const queryClient = useQueryClient();
  const [attempt, setAttempt] = useState(0);
  const [verified, setVerified] = useState(false);
  const [busy, setBusy] = useState(false);
  const [trustError, setTrustError] = useState<string | null>(null);

  const scan = useQuery({
    queryKey: [
      'hosts',
      orgId,
      'scan-key',
      connection?.summary.host,
      connection?.summary.port,
      attempt,
    ],
    queryFn: () =>
      scanHostKeys(orgId, {
        host: connection?.summary.host ?? '',
        port: connection?.summary.port,
      }),
    enabled: Boolean(connection),
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  });
  const keys: HostKeyEntry[] = scan.data ?? [];

  const trust = async () => {
    if (!connection || keys.length === 0) {
      return;
    }
    setBusy(true);
    setTrustError(null);
    try {
      await trustHostKey(orgId, connection.id, {
        fingerprints: keys.map((key) => key.fingerprint),
        confirmChanged: true,
      });
      await queryClient.invalidateQueries({ queryKey: hostsQueryKey(orgId) });
      onResolve?.(true);
    } catch (err) {
      setTrustError(err instanceof Error ? err.message : 'Could not trust the host key');
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {scan.error ? (
        <SettingsErrorBanner
          message={scan.error instanceof Error ? scan.error.message : 'Could not scan the host key'}
          onRetry={() => setAttempt((value) => value + 1)}
          testId="host-trust-error"
        />
      ) : null}
      {trustError ? <SettingsErrorBanner message={trustError} testId="host-trust-error" /> : null}

      <div className="flex items-start gap-2">
        <ShieldCheckIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <p className="text-muted-foreground text-xs leading-relaxed">
          Compare the SHA256 fingerprint with your provider console. The relay stores the key and
          refuses connections when it changes again.
        </p>
      </div>

      {scan.isPending ? <RowListSkeleton rows={2} testId="host-trust-loading" /> : null}

      {keys.length > 0 ? (
        <ul className="flex flex-col divide-y divide-border/60 rounded-lg border">
          {keys.map((key) => (
            <li key={key.fingerprint} className="flex flex-col gap-1 p-3">
              <RowChip tone="info">{key.algorithm}</RowChip>
              <code
                className="select-all break-all font-mono text-xs"
                data-testid="host-trust-fingerprint"
              >
                {key.fingerprint}
              </code>
              <span className="break-all font-mono text-[11px] text-muted-foreground">
                {key.publicKey}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {connection && connection.hostKeys.length > 0 ? (
        <div className="flex flex-col gap-1 text-xs">
          <span className="text-muted-foreground">Previously trusted</span>
          {connection.hostKeys.map((key) => (
            <code key={key.fingerprint} className="break-all font-mono text-muted-foreground">
              {key.algorithm} {key.fingerprint}
            </code>
          ))}
        </div>
      ) : null}

      <div className="flex items-start gap-2 rounded-lg border p-3">
        <Checkbox
          id="host-trust-verified"
          checked={verified}
          onCheckedChange={(next) => setVerified(next === true)}
          data-testid="host-trust-verified"
        />
        <label htmlFor="host-trust-verified" className="cursor-pointer text-sm leading-snug">
          I verified the new fingerprint
        </label>
      </div>

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          disabled={busy || scan.isFetching}
          onClick={() => setAttempt((value) => value + 1)}
          data-testid="host-trust-rescan"
        >
          <RefreshCwIcon className="size-3.5" />
          Scan again
        </Button>
        <Button
          type="button"
          disabled={busy || !verified || keys.length === 0}
          onClick={() => void trust()}
          data-testid="host-trust-confirm"
        >
          Trust key
        </Button>
      </DialogFooter>
    </div>
  );
}
