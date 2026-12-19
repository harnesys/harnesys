import type {
  EvalBenchSnapshot,
  EvalExperimentReport,
  EvalVerdictOutcome,
} from '@harnesys/contracts';
import { AwardIcon, PlayIcon } from 'lucide-react';
import { formatUsd } from '@/shared/lib/format-price';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Progress } from '@/shared/ui/progress';
import { formatFraction, reportHasCriteria, reportWarningList } from '../lab/model/eval-view-model';

function verdictText(snapshot: EvalBenchSnapshot, report: EvalExperimentReport): string {
  const { verdict } = snapshot;
  if (verdict.outcome === 'winner') {
    const label =
      snapshot.participants.find((entry) => entry.id === verdict.winnerParticipantId)?.label ??
      report.participants.find((entry) => entry.id === verdict.winnerParticipantId)?.label;
    return label ? `Winner · ${label}` : 'Winner';
  }
  if (verdict.outcome === 'tie') {
    return 'Tie';
  }
  if (verdict.outcome === 'inconclusive') {
    return 'Inconclusive';
  }
  return 'No verdict yet';
}

function verdictClass(outcome: EvalVerdictOutcome): string {
  if (outcome === 'winner') {
    return 'border-status-ok/30 bg-status-ok/10 text-status-ok';
  }
  if (outcome === 'tie' || outcome === 'inconclusive') {
    return 'border-status-warn/30 bg-status-warn/10 text-status-warn';
  }
  return 'text-muted-foreground';
}

function bestAggregate(report: EvalExperimentReport) {
  let best = null;
  for (const aggregate of report.aggregates) {
    if (aggregate.score === null) {
      continue;
    }
    if (best === null || aggregate.score.mean > (best.score?.mean ?? -1)) {
      best = aggregate;
    }
  }
  return best;
}

function totalCost(report: EvalExperimentReport): number | null {
  let total = 0;
  let found = false;
  for (const aggregate of report.aggregates) {
    const cost = aggregate.metrics.cost;
    if (cost.usd === null || cost.basis === 'unavailable') {
      continue;
    }
    total += cost.usd;
    found = true;
  }
  return found ? total : null;
}

export function EvalResultsSummary({
  snapshot,
  report,
  onOpenVerdict,
  onRunFailed,
  failedCount,
  retryingFailed,
  running,
}: {
  snapshot: EvalBenchSnapshot;
  report: EvalExperimentReport;
  onOpenVerdict: () => void;
  onRunFailed: () => void;
  failedCount: number;
  retryingFailed: boolean;
  running: boolean;
}) {
  const { verdict } = snapshot;
  const notes = verdict.notes.trim();
  const completedTrials = report.trials.filter(
    (trial) => trial.trial.latestRun?.status === 'completed',
  ).length;
  const totalTrials = report.trials.length;
  const percent = totalTrials > 0 ? Math.round((completedTrials / totalTrials) * 100) : 0;
  const best = bestAggregate(report);
  const cost = totalCost(report);
  const warnings = reportWarningList(report);
  const hasCriteria = reportHasCriteria(report);

  return (
    <div className="flex flex-col gap-1.5" data-testid="eval-results-summary">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <Badge variant="outline" className={`gap-1 ${verdictClass(verdict.outcome)}`}>
          <AwardIcon className="size-3" />
          {verdictText(snapshot, report)}
        </Badge>
        {notes ? (
          <span className="max-w-72 truncate text-muted-foreground" title={notes}>
            Notes: {notes}
          </span>
        ) : null}
        {verdict.outcome === 'pending' && snapshot.bench.status === 'completed' ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-5 px-1.5 text-[11px]"
            onClick={onOpenVerdict}
          >
            Set verdict
          </Button>
        ) : null}
        <span className="min-w-0 flex-1" />
        {best?.score ? (
          <span>
            <span className="text-muted-foreground">Best score </span>
            <span className="font-medium">
              {best.label} · {best.score.mean.toFixed(2)}
            </span>
            {hasCriteria && best.successRate !== null ? (
              <span className="text-muted-foreground">
                {' '}
                · {formatFraction(best.successRate)} pass
              </span>
            ) : null}
          </span>
        ) : null}
        <span>
          <span className="text-muted-foreground">Trials </span>
          <span className="font-medium tabular-nums">
            {completedTrials}/{totalTrials}
          </span>
        </span>
        {cost !== null ? (
          <span>
            <span className="text-muted-foreground">Cost </span>
            <span className="font-medium tabular-nums">{formatUsd(cost)}</span>
          </span>
        ) : null}
        {warnings.length > 0 ? (
          <Badge variant="outline" className="border-status-warn/30 text-status-warn">
            {warnings.length} warning{warnings.length === 1 ? '' : 's'}
          </Badge>
        ) : null}
        {failedCount > 0 && !running ? (
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="h-6 gap-1"
            disabled={retryingFailed}
            onClick={onRunFailed}
          >
            <PlayIcon className="size-3" />
            {retryingFailed ? 'Starting…' : `Run failed (${failedCount})`}
          </Button>
        ) : null}
        {running ? (
          <span className="inline-flex items-center gap-1 text-live">
            <span className="size-1.5 animate-pulse rounded-full bg-live" />
            Running
          </span>
        ) : null}
      </div>
      {running && totalTrials > 0 ? (
        <Progress value={percent} className="w-full max-w-xs" aria-label="Trial progress" />
      ) : null}
    </div>
  );
}
