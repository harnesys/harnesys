import type {
  DoctorCheck,
  DoctorCheckStatus,
  HostDoctorReport,
  HostView,
} from '@harnesys/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { RefreshCwIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { runHostDoctor } from '@/shared/api/host-doctor';
import { hostsQueryKey } from '@/shared/api/hosts';
import { studioPath } from '@/shared/config/routes';
import { Button } from '@/shared/ui/button';
import { RowListSkeleton, SettingsEmpty, SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { DOCTOR_CHECK_ICONS, DOCTOR_CHECK_TONES } from './doctor-check-style';
import { openHostDialog } from './host-dialog';
import { sshErrorCodeOf } from './host-error-code';
import { HostTestFailure } from './host-test-failure';

interface DoctorPanelProps {
  orgId: string;
  host: HostView;
  onEdit?: () => void;
  onTrust?: () => void;
  onOpenVault?: () => void;
}

interface FixActions {
  edit: () => void;
  trust: () => void;
  vault: () => void;
  retry: () => void;
}

type DoctorState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ready'; report: HostDoctorReport }
  | { kind: 'error'; error: unknown };

export function DoctorPanel({ orgId, host, onEdit, onTrust, onOpenVault }: DoctorPanelProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const connectionId = host.connection?.id ?? null;
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<DoctorState>(
    connectionId === null ? { kind: 'idle' } : { kind: 'loading' },
  );

  useEffect(() => {
    if (connectionId === null) {
      setState({ kind: 'idle' });
      return;
    }
    let cancelled = false;
    const generation = attempt;
    setState({ kind: 'loading' });
    runHostDoctor(orgId, connectionId)
      .then((report) => {
        if (cancelled || generation !== attempt) {
          return;
        }
        setState({ kind: 'ready', report });
        void queryClient.invalidateQueries({ queryKey: hostsQueryKey(orgId) });
      })
      .catch((error: unknown) => {
        if (!cancelled && generation === attempt) {
          setState({ kind: 'error', error });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [attempt, connectionId, orgId, queryClient]);

  const retry = () => setAttempt((value) => value + 1);
  const actions: FixActions = {
    edit: onEdit ?? (() => void openHostDialog({ orgId, host })),
    trust: onTrust ?? (() => void openHostDialog({ orgId, host })),
    vault: onOpenVault ?? (() => void navigate(studioPath.settings(orgId, 'secrets'))),
    retry,
  };
  const loading = state.kind === 'loading';

  return (
    <section className="flex flex-col gap-3" data-testid="doctor-panel">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="font-medium text-sm">Doctor</p>
          <p className="text-muted-foreground text-xs">
            Read-only checks of the host before fleet provisioning.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={loading || connectionId === null}
          onClick={retry}
          data-testid="doctor-refresh"
        >
          <RefreshCwIcon className={loading ? 'size-3.5 animate-spin' : 'size-3.5'} />
          Refresh
        </Button>
      </div>

      {connectionId === null ? (
        <SettingsEmpty
          title="No SSH connection"
          description="Doctor checks run on SSH hosts."
          testId="doctor-empty"
        />
      ) : null}

      {loading ? <RowListSkeleton rows={6} testId="doctor-loading" /> : null}

      {state.kind === 'error' ? <DoctorError error={state.error} actions={actions} /> : null}

      {state.kind === 'ready' ? (
        <ul
          className="flex flex-col divide-y divide-border/60 rounded-lg border"
          data-testid="doctor-checks"
        >
          {state.report.checks.map((check) => (
            <li
              key={check.id}
              className="flex items-start gap-3 px-3 py-2.5"
              data-testid={`doctor-check-${check.id}`}
            >
              <CheckIcon status={check.status} />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <p className="font-medium text-sm">{check.label}</p>
                <p className="text-muted-foreground text-xs leading-4">{check.detail}</p>
              </div>
              <CheckFix check={check} actions={actions} />
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function CheckIcon({ status }: { status: DoctorCheckStatus }) {
  const Icon = DOCTOR_CHECK_ICONS[status];
  return <Icon className={`mt-0.5 size-4 shrink-0 ${DOCTOR_CHECK_TONES[status]}`} aria-hidden />;
}

function CheckFix({ check, actions }: { check: DoctorCheck; actions: FixActions }) {
  if (check.fix === undefined) {
    return null;
  }
  if (check.fix === 'install-deps' || check.fix === 'make-fleet-node') {
    return <span className="shrink-0 text-muted-foreground text-xs">Use Make fleet node</span>;
  }
  if (check.fix === 'trust-key') {
    return <FixButton label="Trust key" onClick={actions.trust} />;
  }
  if (check.fix === 'edit-credentials') {
    return <FixButton label="Edit credentials" onClick={actions.edit} />;
  }
  if (check.fix === 'open-vault') {
    return <FixButton label="Open Vault" onClick={actions.vault} />;
  }
  if (check.fix === 'retry') {
    return <FixButton label="Retry" onClick={actions.retry} />;
  }
  return null;
}

function FixButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={onClick}>
      {label}
    </Button>
  );
}

function DoctorError({ error, actions }: { error: unknown; actions: FixActions }) {
  const message = error instanceof Error ? error.message : 'The doctor could not run.';
  const code = sshErrorCodeOf(error);
  if (code === null) {
    return <SettingsErrorBanner message={message} onRetry={actions.retry} testId="doctor-error" />;
  }
  return (
    <HostTestFailure
      message={message}
      code={code}
      onEditCredentials={actions.edit}
      onOpenVault={actions.vault}
      onRetry={actions.retry}
      onRescan={actions.trust}
    />
  );
}
