import type { EvalExperimentView } from '@harnesys/contracts';
import { relativeTimeText } from '@/shared/lib/relative-time';

export function EvalExperimentSummary({
  experiment,
  deadlineAt,
  costCapUnverified,
}: {
  experiment: EvalExperimentView;
  deadlineAt: string | null;
  costCapUnverified: boolean;
}) {
  const hasSharedAgent = experiment.participants.some(
    (participant) => participant.isolation === 'shared_agent',
  );
  return (
    <div className="flex flex-col gap-1" data-testid="eval-experiment-summary">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border bg-muted/20 px-3 py-1.5 text-xs">
        <span className="font-medium">Experiment</span>
        <span>{experiment.variantCount} participants</span>
        <span className="text-muted-foreground/50">·</span>
        <span>
          {experiment.completedTrialCount}/{experiment.trialCount} trials done
        </span>
        <span className="text-muted-foreground/50">·</span>
        <span>{experiment.runningTrialCount} running</span>
        <span className="text-muted-foreground/50">·</span>
        <span>{experiment.queuedTrialCount} queued</span>
        <span className="text-muted-foreground/50">·</span>
        <span>{experiment.failedTrialCount} failed</span>
        {deadlineAt ? (
          <>
            <span className="text-muted-foreground/50">·</span>
            <span title={deadlineAt}>Deadline {relativeTimeText(deadlineAt)}</span>
          </>
        ) : null}
      </div>
      {costCapUnverified ? (
        <p className="text-status-warn text-xs">
          Cost cap could not be verified because some settled runs report unavailable cost.
        </p>
      ) : null}
      {hasSharedAgent ? (
        <p className="text-status-warn text-xs">
          Base-agent participants share their agent memory across repeats; customized participants
          run isolated per trial.
        </p>
      ) : null}
    </div>
  );
}
