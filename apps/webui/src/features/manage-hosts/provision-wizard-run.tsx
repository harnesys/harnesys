import type { HostJob, HostView } from '@harnesys/contracts';
import { Loader2Icon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { DialogFooter } from '@/shared/ui/dialog';
import { HostJobProgress } from './host-job-progress';

interface WizardRunPanelProps {
  host: HostView;
  job: HostJob | undefined;
  jobLoading: boolean;
  jobError: unknown;
  starting: boolean;
  onRetry: () => void;
  onUninstall: () => void;
}

export function WizardRunPanel({
  host,
  job,
  jobLoading,
  jobError,
  starting,
  onRetry,
  onUninstall,
}: WizardRunPanelProps) {
  return (
    <div className="flex flex-col gap-3">
      <HostJobProgress job={job} loading={jobLoading} error={jobError ?? undefined} />
      {job?.state === 'failed' ? (
        <div className="flex flex-wrap gap-1">
          {job.kind === 'uninstall' ? (
            <Button type="button" size="sm" disabled={starting} onClick={onUninstall}>
              Retry uninstall
            </Button>
          ) : (
            <Button type="button" size="sm" disabled={starting} onClick={onRetry}>
              Retry
            </Button>
          )}
          {job.kind !== 'uninstall' ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={starting}
              onClick={onUninstall}
            >
              Uninstall
            </Button>
          ) : null}
        </div>
      ) : null}
      {job?.state === 'succeeded' && job.kind !== 'uninstall' ? <DonePanel host={host} /> : null}
    </div>
  );
}

interface WizardStepsFooterProps {
  isFirst: boolean;
  isReview: boolean;
  starting: boolean;
  canNext: boolean;
  blockers: number;
  onCancel: () => void;
  onBack: () => void;
  onNext: () => void;
  onStart: () => void;
}

export function WizardStepsFooter({
  isFirst,
  isReview,
  starting,
  canNext,
  blockers,
  onCancel,
  onBack,
  onNext,
  onStart,
}: WizardStepsFooterProps) {
  return (
    <DialogFooter>
      <Button
        type="button"
        variant="outline"
        disabled={starting}
        onClick={isFirst ? onCancel : onBack}
        data-testid="provision-wizard-back"
      >
        {isFirst ? 'Cancel' : 'Back'}
      </Button>
      {isReview ? (
        <Button
          type="button"
          disabled={starting || blockers > 0}
          onClick={onStart}
          data-testid="provision-wizard-start"
        >
          {starting ? <Loader2Icon className="size-3.5 animate-spin" /> : null}
          Start provisioning
        </Button>
      ) : (
        <Button
          type="button"
          disabled={!canNext}
          onClick={onNext}
          data-testid="provision-wizard-next"
        >
          Next
        </Button>
      )}
    </DialogFooter>
  );
}

function DonePanel({ host }: { host: HostView }) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-status-ok/40 bg-status-ok/5 p-3">
      <p className="font-medium text-sm text-status-ok">Fleet node is online</p>
      <p className="text-muted-foreground text-xs">
        The worker is paired and linked to this host. Moved sources keep their ids.
      </p>
      {host.sourceCount > 0 ? (
        <div className="flex items-start gap-2">
          <Checkbox id="provision-migrate-sources" checked disabled />
          <label htmlFor="provision-migrate-sources" className="text-sm leading-snug">
            Move {host.sourceCount} source{host.sourceCount === 1 ? '' : 's'} to the fleet node. The
            server job migrates SSH sources to host-bound sources automatically.
          </label>
        </div>
      ) : null}
    </div>
  );
}
