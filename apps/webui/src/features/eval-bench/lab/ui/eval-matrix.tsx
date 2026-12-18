import type { EvalExperimentReport, EvalTrialReport } from '@harnesys/contracts';
import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  CircleDashedIcon,
  ClockIcon,
  MinusIcon,
  XCircleIcon,
} from 'lucide-react';
import { Badge } from '@/shared/ui/badge';
import {
  matrixCellKey,
  matrixModel,
  NO_CRITERIA_HINT,
  outcomeClass,
  outcomeLabel,
  reportHasCriteria,
  type TrialOutcome,
  trialOutcome,
} from '../model/eval-view-model';

function OutcomeIcon({ outcome }: { outcome: TrialOutcome }) {
  if (outcome === 'passed') {
    return <CheckCircle2Icon className="size-4 shrink-0 text-status-ok" />;
  }
  if (outcome === 'failed') {
    return <XCircleIcon className="size-4 shrink-0 text-destructive" />;
  }
  if (outcome === 'run_failed') {
    return <AlertTriangleIcon className="size-4 shrink-0 text-destructive" />;
  }
  if (outcome === 'pending') {
    return <ClockIcon className="size-4 shrink-0 text-status-warn" />;
  }
  if (outcome === 'completed') {
    return <CheckCircle2Icon className="size-4 shrink-0 text-muted-foreground" />;
  }
  return <CircleDashedIcon className="size-4 shrink-0 text-muted-foreground" />;
}

function scoreLabel(score: number | null, hasCriteria: boolean): string {
  if (score !== null) {
    return `score ${score.toFixed(2)}`;
  }
  if (hasCriteria) {
    return 'score —';
  }
  return 'Not auto-graded';
}

function MatrixCell({
  trial,
  hasCriteria,
  onOpenTrial,
}: {
  trial: EvalTrialReport | undefined;
  hasCriteria: boolean;
  onOpenTrial: (trialId: string) => void;
}) {
  if (!trial) {
    return (
      <div className="flex h-full min-h-14 items-center justify-center px-2 text-muted-foreground">
        <MinusIcon className="size-4" />
      </div>
    );
  }
  const outcome = trialOutcome(trial, hasCriteria);
  const score = trial.scores.score;
  const runStatus = trial.trial.latestRun?.status ?? 'no run';
  return (
    <button
      type="button"
      data-testid={`eval-matrix-cell-${trial.trial.id}`}
      title={`${outcomeLabel(outcome)} · run ${runStatus} · repeat ${trial.trial.repeatIndex}`}
      onClick={() => onOpenTrial(trial.trial.id)}
      className={`flex h-full min-h-14 w-full flex-col items-start justify-center gap-0.5 rounded-md border px-2 py-1.5 text-left transition-colors hover:bg-muted/60 ${outcomeClass(outcome)}`}
    >
      <span className="flex items-center gap-1.5 font-medium text-xs">
        <OutcomeIcon outcome={outcome} />
        {outcomeLabel(outcome)}
      </span>
      <span className="text-[11px] text-muted-foreground">{scoreLabel(score, hasCriteria)}</span>
    </button>
  );
}

export function EvalMatrix({
  report,
  onOpenTrial,
}: {
  report: EvalExperimentReport;
  onOpenTrial: (trialId: string) => void;
}) {
  const model = matrixModel(report);
  const hasCriteria = reportHasCriteria(report);
  const participants = [...report.participants].sort((a, b) => a.position - b.position);
  if (participants.length === 0 || model.cases.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        No trial matrix yet. Run the eval to plan trials across participants and cases.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3" data-testid="eval-matrix">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium">Trial matrix</span>
        <span className="text-muted-foreground">
          {participants.length} participant{participants.length === 1 ? '' : 's'} ×{' '}
          {model.cases.length} case{model.cases.length === 1 ? '' : 's'} × {model.maxRepeat} repeat
          {model.maxRepeat === 1 ? '' : 's'}
        </span>
        <Badge variant="outline" className="text-muted-foreground">
          Click a cell to inspect the trial
        </Badge>
      </div>
      {!hasCriteria ? (
        <p className="rounded-lg border border-border/60 bg-muted/20 px-2.5 py-2 text-muted-foreground text-xs">
          {NO_CRITERIA_HINT}
        </p>
      ) : null}
      <div className="overflow-auto rounded-xl border bg-card/40">
        <table className="w-full min-w-max border-collapse text-xs">
          <thead>
            <tr className="border-b bg-muted/30">
              <th className="sticky left-0 z-10 min-w-44 border-r bg-muted/30 px-3 py-2 text-left font-medium">
                Participant
              </th>
              {model.cases.map((entry) => (
                <th
                  key={entry.caseId}
                  colSpan={entry.repeats.length}
                  className="border-r px-2 py-2 text-center font-medium last:border-r-0"
                  title={entry.caseId}
                >
                  <div className="max-w-56 truncate">{entry.title}</div>
                  <div className="font-mono font-normal text-[10px] text-muted-foreground">
                    {entry.caseId}
                  </div>
                </th>
              ))}
            </tr>
            <tr className="border-b bg-muted/10">
              <th className="sticky left-0 z-10 border-r bg-muted/10 px-3 py-1 text-left font-normal text-muted-foreground">
                Case / repeat
              </th>
              {model.cases.flatMap((entry) =>
                entry.repeats.map((repeat) => (
                  <th
                    key={`${entry.caseId}-${repeat}`}
                    className="min-w-32 border-r px-2 py-1 text-center font-normal text-muted-foreground last:border-r-0"
                  >
                    Repeat {repeat}
                  </th>
                )),
              )}
            </tr>
          </thead>
          <tbody>
            {participants.map((participant) => {
              const variantHash = report.trials.find(
                (entry) => entry.trial.participantId === participant.id,
              )?.variantHash;
              return (
                <tr key={participant.id} className="border-b last:border-b-0">
                  <th className="sticky left-0 z-10 min-w-44 border-r bg-card px-3 py-2 text-left align-top font-medium">
                    <div className="truncate" title={participant.label}>
                      {participant.label}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1 font-normal text-[10px] text-muted-foreground">
                      <Badge variant="outline" className="text-[10px]">
                        {participant.target.kind}
                      </Badge>
                      {variantHash ? (
                        <span className="font-mono" title={variantHash}>
                          {variantHash.slice(0, 10)}…
                        </span>
                      ) : null}
                    </div>
                  </th>
                  {model.cases.flatMap((entry) =>
                    entry.repeats.map((repeat) => {
                      const key = matrixCellKey(participant.id, entry.caseId, repeat);
                      const trial = model.trialByCell.get(key);
                      return (
                        <td
                          key={`${entry.caseId}-${repeat}`}
                          className="min-w-32 border-r p-1 align-middle last:border-r-0"
                        >
                          <MatrixCell
                            trial={trial}
                            hasCriteria={hasCriteria}
                            onOpenTrial={onOpenTrial}
                          />
                        </td>
                      );
                    }),
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
