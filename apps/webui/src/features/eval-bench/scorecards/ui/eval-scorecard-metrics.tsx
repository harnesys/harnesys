import type { ReactNode } from 'react';
import {
  formatDeterminism,
  formatOrigin,
  formatScorecardCost,
  formatScorecardPercent,
  formatScorecardScore,
} from '../model/scorecard-format';
import type { ScorecardOutcomeCounts, ScorecardViewData } from '../model/scorecard-view';

function MetricCell({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-lg border border-border/60 bg-muted/10 px-2.5 py-2">
      <dt className="text-[10px] text-muted-foreground uppercase tracking-wide">{label}</dt>
      <dd className="font-medium text-sm leading-snug">{value}</dd>
    </div>
  );
}

export function ScorecardOutcomeChips({ counts }: { counts: ScorecardOutcomeCounts | null }) {
  if (!counts) {
    return null;
  }
  const entries: Array<[string, number]> = [
    ['passed', counts.passed],
    ['failed', counts.failed],
    ['run failed', counts.runFailed],
    ['pending', counts.pending],
  ];
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs" data-testid="scorecard-outcomes">
      {entries.map(([label, value]) => (
        <span key={label} className="rounded-md border border-border/50 bg-muted/20 px-1.5 py-0.5">
          {label} <span className="font-medium">{value}</span>
        </span>
      ))}
    </div>
  );
}

export function ScorecardMetricsGrid({ data }: { data: ScorecardViewData }) {
  const { aggregate } = data;
  return (
    <div className="flex flex-col gap-2">
      <dl className="grid gap-2 sm:grid-cols-3">
        <MetricCell label="Success rate" value={formatScorecardPercent(aggregate.successRate)} />
        <MetricCell label="Score" value={formatScorecardScore(aggregate.score)} />
        <MetricCell label="Cost (coverage)" value={formatScorecardCost(aggregate.cost)} />
      </dl>
      <ScorecardOutcomeChips counts={aggregate.outcomeCounts} />
      <dl className="grid gap-2 text-xs sm:grid-cols-2">
        <div className="rounded-lg border border-border/60 bg-muted/10 px-2.5 py-2">
          <dt className="text-[10px] text-muted-foreground uppercase tracking-wide">Determinism</dt>
          <dd className="text-muted-foreground">{formatDeterminism(data.determinism)}</dd>
        </div>
        <div className="rounded-lg border border-border/60 bg-muted/10 px-2.5 py-2">
          <dt className="text-[10px] text-muted-foreground uppercase tracking-wide">Origin</dt>
          <dd className="text-muted-foreground">{formatOrigin(data.origin)}</dd>
        </div>
      </dl>
    </div>
  );
}
