import type {
  HostJob,
  HostJobKind,
  HostJobState,
  HostJobStep,
  HostJobStepState,
} from '@harnesys/contracts';
import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  CircleIcon,
  Loader2Icon,
  MinusCircleIcon,
  XCircleIcon,
} from 'lucide-react';
import { ScrollArea } from '@/shared/ui/scroll-area';
import { RowListSkeleton, SettingsErrorBanner } from '@/shared/ui/settings-kit';

const STEP_ICONS: Record<HostJobStepState, typeof CircleIcon> = {
  pending: CircleIcon,
  running: Loader2Icon,
  done: CheckCircle2Icon,
  failed: XCircleIcon,
  skipped: MinusCircleIcon,
};

const STEP_TONES: Record<HostJobStepState, string> = {
  pending: 'text-muted-foreground/60',
  running: 'animate-spin text-status-info',
  done: 'text-status-ok',
  failed: 'text-destructive',
  skipped: 'text-muted-foreground',
};

interface HostJobProgressProps {
  job: HostJob | null | undefined;
  loading?: boolean;
  error?: unknown;
}

export function HostJobProgress({ job, loading = false, error }: HostJobProgressProps) {
  if (error !== undefined) {
    return (
      <SettingsErrorBanner
        message={error instanceof Error ? error.message : 'Could not load the job'}
        testId="host-job-error"
      />
    );
  }
  if (loading && !job) {
    return <RowListSkeleton rows={4} testId="host-job-loading" />;
  }
  if (!job) {
    return null;
  }
  return (
    <div className="flex flex-col gap-3" data-testid="host-job-progress">
      <div className="flex items-center justify-between gap-3">
        <p className="font-medium text-sm">{jobKindLabel(job.kind)}</p>
        <span className="text-muted-foreground text-xs">{jobStateLabel(job.state)}</span>
      </div>

      <ul className="flex flex-col divide-y divide-border/60 rounded-lg border">
        {job.steps.map((step) => (
          <HostJobStepRow key={step.id} step={step} />
        ))}
      </ul>

      {job.state === 'failed' && job.error ? (
        <SettingsErrorBanner message={job.error} testId="host-job-failed" />
      ) : null}
      {job.state === 'succeeded' ? (
        <div
          className="flex flex-col gap-1 rounded-md border border-status-ok/40 bg-status-ok/10 px-3 py-2"
          data-testid="host-job-succeeded"
        >
          <p className="font-medium text-sm text-status-ok">Job finished</p>
          <p className="text-foreground text-xs">
            {job.kind === 'uninstall'
              ? 'The worker was stopped and the fleet node was removed.'
              : 'All steps completed. The fleet node is up to date.'}
          </p>
        </div>
      ) : null}

      <JobLog job={job} />
    </div>
  );
}

function HostJobStepRow({ step }: { step: HostJobStep }) {
  const Icon = STEP_ICONS[step.state];
  return (
    <li className="flex items-start gap-3 px-3 py-2" data-testid={`host-job-step-${step.id}`}>
      <Icon className={`mt-0.5 size-4 shrink-0 ${STEP_TONES[step.state]}`} aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-sm">{step.label}</span>
        {step.detail ? (
          <span className="break-words text-muted-foreground text-xs">{step.detail}</span>
        ) : null}
      </div>
      <span className="shrink-0 text-muted-foreground text-xs">{stepStateLabel(step.state)}</span>
    </li>
  );
}

function JobLog({ job }: { job: HostJob }) {
  if (job.logTail.trim().length === 0) {
    return null;
  }
  return (
    <div className="flex flex-col gap-1">
      <p className="flex items-center gap-1.5 text-muted-foreground text-xs">
        <AlertTriangleIcon className="size-3.5" aria-hidden />
        Output tail
      </p>
      <ScrollArea className="h-48 rounded-lg border bg-muted/30">
        <pre className="whitespace-pre-wrap break-words p-3 font-mono text-[11px] leading-4">
          {job.logTail}
        </pre>
      </ScrollArea>
    </div>
  );
}

function jobKindLabel(kind: HostJobKind): string {
  if (kind === 'provision') {
    return 'Provisioning';
  }
  if (kind === 'update') {
    return 'Worker maintenance';
  }
  if (kind === 'restart') {
    return 'Worker restart';
  }
  return 'Uninstall';
}

function jobStateLabel(state: HostJobState): string {
  if (state === 'running') {
    return 'Running';
  }
  if (state === 'succeeded') {
    return 'Succeeded';
  }
  return 'Failed';
}

function stepStateLabel(state: HostJobStepState): string {
  if (state === 'running') {
    return 'Running';
  }
  if (state === 'done') {
    return 'Done';
  }
  if (state === 'failed') {
    return 'Failed';
  }
  if (state === 'skipped') {
    return 'Skipped';
  }
  return 'Pending';
}
