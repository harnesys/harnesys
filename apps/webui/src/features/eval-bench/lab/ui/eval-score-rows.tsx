import type {
  EvalEffectiveCriterionScore,
  EvalJsonValue,
  EvalScoreView,
} from '@harnesys/contracts';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';

function criterionState(criterion: EvalEffectiveCriterionScore): string {
  if (criterion.pending) {
    return 'pending';
  }
  if (criterion.effective?.passed === true) {
    return 'passed';
  }
  if (criterion.effective?.passed === false) {
    return 'failed';
  }
  return 'ungraded';
}

function criterionStateClass(criterion: EvalEffectiveCriterionScore): string {
  if (criterion.pending) {
    return 'border-status-warn/30 bg-status-warn/10 text-status-warn';
  }
  if (criterion.effective?.passed === true) {
    return 'border-status-ok/30 bg-status-ok/10 text-status-ok';
  }
  if (criterion.effective?.passed === false) {
    return 'border-destructive/30 bg-destructive/10 text-destructive';
  }
  return 'text-muted-foreground';
}

function formatScoreValue(value: number | null): string {
  return value === null ? '—' : value.toFixed(2);
}

function passedSuffix(passed: boolean | null): string {
  if (passed === null) {
    return '';
  }
  return passed ? ' · pass' : ' · fail';
}

function verdictLabel(passed: boolean | null): string {
  if (passed === null) {
    return 'no verdict';
  }
  return passed ? 'pass' : 'fail';
}

function jsonText(value: EvalJsonValue): string {
  return JSON.stringify(value, null, 2) ?? String(value);
}

export function EvalCriteriaEffective({
  criteria,
  onOverride,
}: {
  criteria: readonly EvalEffectiveCriterionScore[];
  onOverride?: (criterionKey: string) => void;
}) {
  if (criteria.length === 0) {
    return <p className="text-muted-foreground text-xs">No criteria recorded for this trial.</p>;
  }
  return (
    <div className="flex flex-col gap-1.5">
      {criteria.map((criterion) => {
        const effective = criterion.effective;
        return (
          <div
            key={criterion.criterionKey}
            className="flex flex-col gap-1 rounded-lg border border-border/60 bg-muted/10 px-2.5 py-1.5"
            data-testid={`eval-criterion-${criterion.criterionKey}`}
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium font-mono text-xs">{criterion.criterionKey}</span>
              <Badge variant="outline" className={criterionStateClass(criterion)}>
                {criterionState(criterion)}
              </Badge>
              <span className="text-muted-foreground text-xs">
                {criterion.required ? 'required' : 'optional'} · weight {criterion.weight}
              </span>
              {effective ? (
                <span className="text-muted-foreground text-xs">
                  effective: {effective.graderKind} · {formatScoreValue(effective.score)}
                  {passedSuffix(effective.passed)}
                </span>
              ) : null}
              {onOverride ? <span className="min-w-0 flex-1" /> : null}
              {onOverride ? (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => onOverride(criterion.criterionKey)}
                >
                  Override
                </Button>
              ) : null}
            </div>
            {effective?.rationale ? (
              <p className="whitespace-pre-wrap break-words text-muted-foreground text-xs">
                {effective.rationale}
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export function EvalScoreRows({
  scores,
  effectiveIds,
}: {
  scores: readonly EvalScoreView[];
  effectiveIds?: ReadonlySet<string>;
}) {
  if (scores.length === 0) {
    return <p className="text-muted-foreground text-xs">No score rows recorded yet.</p>;
  }
  return (
    <div className="flex flex-col gap-1.5" data-testid="eval-score-rows">
      {scores.map((score) => {
        const isEffective = effectiveIds?.has(score.id) ?? false;
        return (
          <details
            key={score.id}
            className="rounded-lg border border-border/60 bg-card/50 px-2.5 py-1.5 text-xs"
            open={false}
          >
            <summary className="flex cursor-pointer flex-wrap items-center gap-1.5">
              <span className="font-medium font-mono">{score.criterionKey}</span>
              <Badge variant="outline">{score.graderKind}</Badge>
              {isEffective ? (
                <Badge variant="outline" className="border-live/30 bg-live/10 text-live">
                  effective
                </Badge>
              ) : null}
              <span className="text-muted-foreground">
                {score.graderId}@{score.graderVersion}
              </span>
              <span className="text-muted-foreground">
                {verdictLabel(score.passed)} · score {formatScoreValue(score.score)}
                {score.confidence === null ? '' : ` · conf ${score.confidence.toFixed(2)}`}
              </span>
            </summary>
            <div className="mt-1.5 flex flex-col gap-1.5">
              {score.rationale ? (
                <p className="whitespace-pre-wrap break-words text-muted-foreground">
                  {score.rationale}
                </p>
              ) : null}
              <div className="grid gap-1.5 md:grid-cols-2">
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
                    Evidence
                  </span>
                  <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/30 p-1.5 font-mono text-[11px]">
                    {jsonText(score.evidence)}
                  </pre>
                </div>
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
                    Provenance
                  </span>
                  <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/30 p-1.5 font-mono text-[11px]">
                    {jsonText(score.provenance)}
                  </pre>
                </div>
              </div>
            </div>
          </details>
        );
      })}
    </div>
  );
}
