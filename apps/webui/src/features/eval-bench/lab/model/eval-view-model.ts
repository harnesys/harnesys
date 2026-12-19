import type {
  EvalAggregateView,
  EvalCostAggregate,
  EvalExperimentReport,
  EvalIsolationKind,
  EvalTrialReport,
} from '@harnesys/contracts';
import { formatUsd } from '@/shared/lib/format-price';

export type TrialOutcome =
  | 'passed'
  | 'failed'
  | 'run_failed'
  | 'pending'
  | 'ungraded'
  | 'completed'
  | 'not_started';

export interface MatrixCaseColumn {
  caseId: string;
  title: string;
  repeats: number[];
}

export interface MatrixModel {
  cases: MatrixCaseColumn[];
  maxRepeat: number;
  trialByCell: Map<string, EvalTrialReport>;
}

export function reportHasCriteria(report: EvalExperimentReport): boolean {
  return report.suite?.definition.cases.some((entry) => entry.criteria.length > 0) ?? false;
}

export function failedTrialIds(report: EvalExperimentReport): string[] {
  return report.trials
    .filter((trial) => {
      const status = trial.trial.latestRun?.status;
      return status === 'failed' || status === 'timed_out' || status === 'cancelled';
    })
    .map((trial) => trial.trial.id);
}

export const NO_CRITERIA_HINT =
  'This eval has no suite criteria, so runs are not auto-graded. Add a preset or suite with criteria for automatic scoring; the human verdict remains available.';

export function trialOutcome(trial: EvalTrialReport, hasCriteria = true): TrialOutcome {
  const run = trial.trial.latestRun;
  if (!run) {
    return hasCriteria ? 'pending' : 'not_started';
  }
  if (run.status === 'queued' || run.status === 'pending' || run.status === 'running') {
    return 'pending';
  }
  if (run.status !== 'completed') {
    return 'run_failed';
  }
  if (trial.scores.passed === true) {
    return 'passed';
  }
  if (trial.scores.passed === false) {
    return 'failed';
  }
  if (!hasCriteria) {
    return 'completed';
  }
  return trial.scores.pending ? 'pending' : 'ungraded';
}

export function outcomeLabel(outcome: TrialOutcome): string {
  if (outcome === 'passed') {
    return 'Pass';
  }
  if (outcome === 'failed') {
    return 'Fail';
  }
  if (outcome === 'run_failed') {
    return 'Run failed';
  }
  if (outcome === 'pending') {
    return 'Pending';
  }
  if (outcome === 'completed') {
    return 'Completed';
  }
  if (outcome === 'not_started') {
    return 'Not run';
  }
  return 'Ungraded';
}

export function outcomeClass(outcome: TrialOutcome): string {
  if (outcome === 'passed') {
    return 'border-status-ok/30 bg-status-ok/10 text-status-ok';
  }
  if (outcome === 'failed' || outcome === 'run_failed') {
    return 'border-destructive/30 bg-destructive/10 text-destructive';
  }
  if (outcome === 'completed' || outcome === 'not_started') {
    return 'border-border/60 bg-muted/20 text-muted-foreground';
  }
  return 'border-status-warn/30 bg-status-warn/10 text-status-warn';
}

export function matrixCellKey(participantId: string, caseId: string, repeatIndex: number): string {
  return `${participantId}:${caseId}:${repeatIndex}`;
}

export function caseTitle(report: EvalExperimentReport, caseId: string): string {
  const found = report.suite?.definition.cases.find((entry) => entry.id === caseId);
  return found ? found.title : caseId;
}

export function matrixModel(report: EvalExperimentReport): MatrixModel {
  const titles = new Map<string, string>();
  const orderedCaseIds: string[] = [];
  for (const entry of report.suite?.definition.cases ?? []) {
    titles.set(entry.id, entry.title);
    orderedCaseIds.push(entry.id);
  }
  const extraCaseIds = new Set<string>();
  let maxRepeat = report.bench.repeatCount;
  const trialByCell = new Map<string, EvalTrialReport>();
  for (const trial of report.trials) {
    extraCaseIds.add(trial.trial.caseId);
    maxRepeat = Math.max(maxRepeat, trial.trial.repeatIndex);
    trialByCell.set(
      matrixCellKey(trial.trial.participantId, trial.trial.caseId, trial.trial.repeatIndex),
      trial,
    );
  }
  for (const caseId of [...extraCaseIds].sort()) {
    if (!titles.has(caseId)) {
      orderedCaseIds.push(caseId);
    }
  }
  const repeats = Array.from({ length: maxRepeat }, (_, index) => index + 1);
  const cases = orderedCaseIds.map((caseId) => ({
    caseId,
    title: titles.get(caseId) ?? caseId,
    repeats,
  }));
  return { cases, maxRepeat, trialByCell };
}

export function maxAggregateScore(aggregates: readonly EvalAggregateView[]): number | null {
  let best: number | null = null;
  for (const aggregate of aggregates) {
    const mean = aggregate.score?.mean ?? null;
    if (mean !== null && (best === null || mean > best)) {
      best = mean;
    }
  }
  return best;
}

export function isRecommendedAggregate(
  aggregate: EvalAggregateView,
  aggregates: readonly EvalAggregateView[],
): boolean {
  const best = maxAggregateScore(aggregates);
  if (best === null || aggregate.score === null) {
    return false;
  }
  return aggregate.score.mean === best && aggregate.successRate !== null;
}

export function flakyCases(aggregate: EvalAggregateView) {
  return aggregate.stability.cases.filter((entry) => !entry.stable);
}

export function formatCostAggregate(cost: EvalCostAggregate): string {
  if (cost.usd === null || cost.basis === 'unavailable') {
    return 'n/a';
  }
  return `${formatUsd(cost.usd)} ${cost.basis}`;
}

export function formatFraction(value: number | null): string {
  if (value === null) {
    return '—';
  }
  return `${Math.round(value * 100)}%`;
}

export function formatMetric(value: number | null, digits = 1): string {
  if (value === null) {
    return '—';
  }
  return Number.isInteger(value) ? String(value) : value.toFixed(digits);
}

export function formatMetricStat(
  stat: { mean: number | null; stddev: number | null; count: number },
  digits = 1,
): string {
  if (stat.mean === null) {
    return '—';
  }
  const mean = formatMetric(stat.mean, digits);
  if (stat.stddev === null || stat.count < 2) {
    return `${mean} (n=${stat.count})`;
  }
  return `${mean} ± ${formatMetric(stat.stddev, digits)} (n=${stat.count})`;
}

export function isolationWarning(isolation: EvalIsolationKind): string | null {
  if (isolation === 'shared_agent') {
    return 'Base-agent repeats share persistent agent memory and state; trials are not memory-isolated.';
  }
  if (isolation === 'external_pane') {
    return 'External CLI panes run in isolated workspaces; model state may persist outside the pane.';
  }
  return null;
}

export function determinismNote(report: EvalExperimentReport): string {
  const seed = report.determinism.seed;
  const temperature = report.determinism.temperature;
  const recorded = [
    seed === null ? 'seed not set' : `seed ${seed}`,
    temperature === null ? 'temperature not set' : `temperature ${temperature}`,
  ];
  return `${recorded.join(', ')} — ${report.determinism.note}`;
}

export function costCapWarning(report: EvalExperimentReport): boolean {
  return (
    report.diagnosis.costCapUnverified ||
    report.bench.costCapUnverified ||
    report.warnings.includes('cost_cap_unverified')
  );
}

export function reportWarningList(report: EvalExperimentReport): string[] {
  const warnings = new Set(report.warnings);
  if (costCapWarning(report)) {
    warnings.add('cost_cap_unverified');
  }
  if (report.aggregates.some((entry) => entry.isolation === 'shared_agent')) {
    warnings.add('shared_agent_isolation');
  }
  return [...warnings];
}
