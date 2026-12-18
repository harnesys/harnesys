import type { EvalAggregateView, EvalExperimentReport, EvalVariantView } from '@harnesys/contracts';
import { useState } from 'react';
import { formatDuration } from '@/entities/session';
import { formatTokenCount } from '@/shared/lib/format-tokens';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import { warningLabel } from '../model/eval-diagnosis-model';
import {
  costCapWarning,
  determinismNote,
  flakyCases,
  formatCostAggregate,
  formatFraction,
  formatMetricStat,
  isolationWarning,
  isRecommendedAggregate,
  NO_CRITERIA_HINT,
  reportHasCriteria,
  reportWarningList,
} from '../model/eval-view-model';
import { EvalPromoteDialog } from './eval-promote-dialog';

function OutcomeCount({ label, value }: { label: string; value: number }) {
  return (
    <span className="rounded-md border border-border/50 bg-muted/20 px-1.5 py-0.5 text-xs">
      {label} <span className="font-medium">{value}</span>
    </span>
  );
}

function formatDurationStat(stat: {
  mean: number | null;
  stddev: number | null;
  count: number;
}): string {
  if (stat.mean === null) {
    return '—';
  }
  const mean = formatDuration(Math.round(stat.mean));
  if (stat.stddev === null || stat.count < 2) {
    return `${mean} (n=${stat.count})`;
  }
  return `${mean} ± ${formatDuration(Math.round(stat.stddev))} (n=${stat.count})`;
}

function formatTokenStat(stat: {
  mean: number | null;
  stddev: number | null;
  count: number;
}): string {
  if (stat.mean === null) {
    return '—';
  }
  const mean = formatTokenCount(Math.round(stat.mean));
  if (stat.stddev === null || stat.count < 2) {
    return `${mean} (n=${stat.count})`;
  }
  return `${mean} ± ${formatTokenCount(Math.round(stat.stddev))} (n=${stat.count})`;
}

function MetricRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium">{value}</span>
    </div>
  );
}

function AggregateCard({
  aggregate,
  report,
  best,
  hasCriteria,
  onPromote,
}: {
  aggregate: EvalAggregateView;
  report: EvalExperimentReport;
  best: boolean;
  hasCriteria: boolean;
  onPromote: (variant: EvalVariantView) => void;
}) {
  const unstable = flakyCases(aggregate);
  const warning = isolationWarning(aggregate.isolation);
  const score = aggregate.score;
  const variant = aggregate.variantId
    ? (report.variants.find((entry) => entry.id === aggregate.variantId) ?? null)
    : null;
  return (
    <Card data-testid={`eval-aggregate-${aggregate.participantId}`}>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-1.5">
          <CardTitle>{aggregate.label}</CardTitle>
          {best ? (
            <Badge variant="outline" className="border-status-ok/30 bg-status-ok/10 text-status-ok">
              Top mean score
            </Badge>
          ) : null}
          {unstable.length > 0 ? (
            <Badge
              variant="outline"
              className="border-status-warn/30 bg-status-warn/10 text-status-warn"
            >
              Flaky · {unstable.length} case{unstable.length === 1 ? '' : 's'}
            </Badge>
          ) : null}
          <Badge variant="outline">{aggregate.isolation}</Badge>
          {aggregate.variantId ? (
            <Badge variant="outline" className="font-mono text-[10px]" title={aggregate.variantId}>
              variant {aggregate.variantId.slice(0, 8)}…
            </Badge>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-lg border border-border/60 bg-muted/10 px-2.5 py-2">
            <div className="text-[10px] text-muted-foreground">
              {hasCriteria ? 'Success rate' : 'Auto-grading'}
            </div>
            <div className="font-heading font-medium text-lg">
              {hasCriteria ? formatFraction(aggregate.successRate) : '—'}
            </div>
          </div>
          <div className="rounded-lg border border-border/60 bg-muted/10 px-2.5 py-2">
            <div className="text-[10px] text-muted-foreground uppercase tracking-wide">Score</div>
            <div className="font-heading font-medium text-lg">
              {score === null ? '—' : `${score.mean.toFixed(2)} ± ${score.stddev.toFixed(2)}`}
            </div>
            {score ? (
              <div className="text-[11px] text-muted-foreground">
                median {score.median.toFixed(2)}
              </div>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {hasCriteria ? (
            <>
              <OutcomeCount label="passed" value={aggregate.outcomes.passed} />
              <OutcomeCount label="failed" value={aggregate.outcomes.failed} />
            </>
          ) : null}
          <OutcomeCount label="run failed" value={aggregate.outcomes.runFailed} />
          {hasCriteria ? <OutcomeCount label="pending" value={aggregate.outcomes.pending} /> : null}
          <span className="text-muted-foreground text-xs">
            {aggregate.trialCount} trial{aggregate.trialCount === 1 ? '' : 's'}
          </span>
        </div>
        <div className="flex flex-col gap-1 rounded-lg border border-border/60 bg-muted/10 px-2.5 py-2">
          <MetricRow
            label="Outcome stability"
            value={`${formatFraction(aggregate.stability.fraction)} (${aggregate.stability.consistentCases}/${aggregate.stability.casesWithRepeats} cases)`}
          />
          {unstable.length > 0 ? (
            <div className="text-status-warn text-xs">
              Unstable cases: {unstable.map((entry) => entry.caseId).join(', ')}
            </div>
          ) : null}
          <MetricRow
            label="Artifact stability (manifest)"
            value={formatFraction(aggregate.artifactStability.manifestFraction)}
          />
          <MetricRow
            label="Final text stability"
            value={formatFraction(aggregate.artifactStability.finalTextFraction)}
          />
        </div>
        <div className="flex flex-col gap-1 rounded-lg border border-border/60 bg-muted/10 px-2.5 py-2">
          <MetricRow label="Steps" value={formatMetricStat(aggregate.metrics.steps)} />
          <MetricRow label="Wall time" value={formatDurationStat(aggregate.metrics.wallTimeMs)} />
          <MetricRow label="Tool calls" value={formatMetricStat(aggregate.metrics.toolCalls)} />
          <MetricRow label="Tool errors" value={formatMetricStat(aggregate.metrics.toolErrors)} />
          <MetricRow label="Total tokens" value={formatTokenStat(aggregate.metrics.totalTokens)} />
          <MetricRow
            label="Cost"
            value={`${formatCostAggregate(aggregate.metrics.cost)} (${aggregate.metrics.cost.known}/${aggregate.metrics.cost.total} known)`}
          />
        </div>
        {warning ? <p className="text-status-warn text-xs">{warning}</p> : null}
        <div className="flex justify-end">
          {variant ? (
            <Button type="button" variant="outline" size="sm" onClick={() => onPromote(variant)}>
              Promote participant settings
            </Button>
          ) : (
            <span className="text-muted-foreground text-xs">
              No customized participant to promote
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export function EvalAggregates({ orgId, report }: { orgId: string; report: EvalExperimentReport }) {
  const [promoteVariant, setPromoteVariant] = useState<EvalVariantView | null>(null);
  const warnings = reportWarningList(report);
  const costWarning = costCapWarning(report);
  const hasCriteria = reportHasCriteria(report);
  if (report.aggregates.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        No aggregates yet. Aggregates appear once trials are planned and run.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3" data-testid="eval-aggregates">
      {!hasCriteria ? (
        <p className="rounded-lg border border-border/60 bg-muted/20 px-2.5 py-2 text-muted-foreground text-xs">
          {NO_CRITERIA_HINT}
        </p>
      ) : null}
      <div className="flex flex-col gap-1.5 rounded-xl border bg-muted/10 px-3 py-2 text-xs">
        <div>
          <span className="font-medium">Determinism: </span>
          <span className="text-muted-foreground">{determinismNote(report)}</span>
        </div>
        {costWarning ? (
          <p className="text-status-warn">{warningLabel('cost_cap_unverified')}</p>
        ) : null}
        {warnings.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium text-status-warn">Warnings</span>
            {warnings.map((code) => (
              <Badge
                key={code}
                variant="outline"
                className="border-status-warn/30 text-status-warn"
              >
                {warningLabel(code)}
              </Badge>
            ))}
          </div>
        ) : null}
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        {report.aggregates.map((aggregate) => (
          <AggregateCard
            key={aggregate.participantId}
            aggregate={aggregate}
            report={report}
            best={hasCriteria && isRecommendedAggregate(aggregate, report.aggregates)}
            hasCriteria={hasCriteria}
            onPromote={setPromoteVariant}
          />
        ))}
      </div>
      {promoteVariant ? (
        <EvalPromoteDialog
          key={promoteVariant.id}
          orgId={orgId}
          variant={promoteVariant}
          onClose={() => setPromoteVariant(null)}
        />
      ) : null}
    </div>
  );
}
