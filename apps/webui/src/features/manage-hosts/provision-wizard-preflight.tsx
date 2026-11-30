import type { DoctorCheckStatus, HostDoctorReport } from '@harnesys/contracts';
import { AlertTriangleIcon, RefreshCwIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { RowListSkeleton, SettingsErrorBanner, SettingsWarnBanner } from '@/shared/ui/settings-kit';
import { DOCTOR_CHECK_ICONS, DOCTOR_CHECK_TONES } from './doctor-check-style';
import { dependencyChecks, privilegeCheck } from './provision-wizard-plan';

interface ProvisionPreflightProps {
  report: HostDoctorReport | null;
  loading: boolean;
  error: unknown | null;
  docker: boolean;
  onDockerChange: (docker: boolean) => void;
  onRefresh: () => void;
}

export function ProvisionPreflight({
  report,
  loading,
  error,
  docker,
  onDockerChange,
  onRefresh,
}: ProvisionPreflightProps) {
  const privilege = privilegeCheck(report);
  const dependencies = dependencyChecks(report);
  const warnings = report?.checks.filter((check) => check.status === 'warn') ?? [];

  return (
    <div className="flex flex-col gap-3" data-testid="provision-preflight">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <p className="font-medium text-sm">Preflight</p>
          <p className="text-muted-foreground text-xs">
            The relay checks the SSH host before it changes anything.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={loading}
          onClick={onRefresh}
          data-testid="provision-preflight-refresh"
        >
          <RefreshCwIcon className={loading ? 'size-3.5 animate-spin' : 'size-3.5'} />
          Refresh
        </Button>
      </div>

      {error !== null ? (
        <SettingsErrorBanner
          message={error instanceof Error ? error.message : 'The doctor could not run'}
          onRetry={onRefresh}
          testId="provision-preflight-error"
        />
      ) : null}

      {loading && !report ? (
        <RowListSkeleton rows={6} testId="provision-preflight-loading" />
      ) : null}

      {report ? (
        <ul className="flex flex-col divide-y divide-border/60 rounded-lg border">
          {report.checks.map((check) => (
            <li
              key={check.id}
              className="flex items-start gap-3 px-3 py-2"
              data-testid={`provision-check-${check.id}`}
            >
              <CheckIcon status={check.status} />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-sm">{check.label}</span>
                <span className="text-muted-foreground text-xs leading-4">{check.detail}</span>
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {privilege && privilege.status !== 'ok' ? (
        <SettingsWarnBanner title="Root access required" testId="provision-privilege-banner">
          Connect as root or as a non-root user with passwordless sudo to install dependencies and
          the worker service.
        </SettingsWarnBanner>
      ) : null}

      {dependencies.length > 0 ? (
        <div className="flex flex-col gap-2 rounded-lg border p-3" data-testid="provision-deps">
          <div className="flex items-start gap-2">
            <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-status-warn" />
            <div className="flex flex-col gap-0.5">
              <p className="font-medium text-sm">Install missing dependencies</p>
              <p className="text-muted-foreground text-xs leading-4">
                The plan installs {dependencies.map((check) => check.label).join(', ')} with the
                system package manager before the Harnesys binaries. Root or passwordless sudo is
                required.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-2">
            <Checkbox
              id="provision-docker"
              checked={docker}
              onCheckedChange={(next) => onDockerChange(next === true)}
              data-testid="provision-docker"
            />
            <label htmlFor="provision-docker" className="cursor-pointer text-sm leading-snug">
              Also install Docker on the target
            </label>
          </div>
        </div>
      ) : null}

      {warnings.length > 0 ? (
        <p className="text-muted-foreground text-xs" data-testid="provision-warnings">
          {warnings.length} warning{warnings.length === 1 ? '' : 's'} will not block provisioning.
        </p>
      ) : null}
    </div>
  );
}

function CheckIcon({ status }: { status: DoctorCheckStatus }) {
  const Icon = DOCTOR_CHECK_ICONS[status];
  return <Icon className={`mt-0.5 size-4 shrink-0 ${DOCTOR_CHECK_TONES[status]}`} aria-hidden />;
}
