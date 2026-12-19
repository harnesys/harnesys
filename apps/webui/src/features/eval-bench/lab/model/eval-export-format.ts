import type { EvalExperimentReport } from '@harnesys/contracts';
import { verdictOutcomeLabel } from '../../model/eval-format';
import { formatCostAggregate, formatFraction, reportHasCriteria } from './eval-view-model';

function escapeCsv(value: string | number | boolean | null): string {
  const text = value === null ? '' : String(value);
  if (text.includes(',') || text.includes('"') || text.includes('\n')) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

function safeFileSlug(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'eval'
  );
}

function labelsOf(report: EvalExperimentReport): Map<string, string> {
  return new Map(
    report.participants.map((participant) => [participant.id, participant.label] as const),
  );
}

export function evalSummaryMarkdown(report: EvalExperimentReport): string {
  const labels = labelsOf(report);
  const verdict = report.verdict;
  let verdictLine = verdictOutcomeLabel(verdict.outcome);
  if (verdict.outcome === 'winner') {
    const winner =
      verdict.winnerParticipantId === null
        ? null
        : (labels.get(verdict.winnerParticipantId) ?? null);
    verdictLine = winner ? `Winner — ${winner}` : 'Winner';
  }
  const lines = [
    `# ${report.bench.title}`,
    '',
    `- Status: ${report.bench.status}`,
    `- Suite: ${report.suite ? `${report.suite.definition.name} v${report.suite.version}` : 'Single prompt'}`,
    `- Participants: ${report.participants.length}`,
    `- Trials: ${report.trials.length}`,
    `- Verdict: ${verdictLine}`,
  ];
  if (verdict.notes.trim().length > 0) {
    lines.push(`- Verdict notes: ${verdict.notes.trim()}`);
  }
  if (report.warnings.length > 0) {
    lines.push(`- Warnings: ${report.warnings.join(', ')}`);
  }
  lines.push(
    '',
    '## Participants',
    '',
    '| Participant | Trials | Passed | Failed | Run failed | Success rate | Mean score | Cost |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  );
  const hasCriteria = reportHasCriteria(report);
  for (const aggregate of report.aggregates) {
    const cost = aggregate.metrics.cost;
    const costText =
      cost.usd === null || cost.basis === 'unavailable' ? '—' : formatCostAggregate(cost);
    const label = aggregate.label.replaceAll('|', '\\|');
    lines.push(
      `| ${label} | ${aggregate.trialCount} | ${hasCriteria ? aggregate.outcomes.passed : '—'} | ${hasCriteria ? aggregate.outcomes.failed : '—'} | ${aggregate.outcomes.runFailed} | ${formatFraction(aggregate.successRate)} | ${aggregate.score === null ? '—' : aggregate.score.mean.toFixed(2)} | ${costText} |`,
    );
  }
  return `${lines.join('\n')}\n`;
}

export function evalTrialsCsv(report: EvalExperimentReport): string {
  const labels = labelsOf(report);
  const header = [
    'participant',
    'case',
    'repeat',
    'trial_id',
    'latest_run_status',
    'attempt',
    'run_count',
    'score',
    'passed',
    'pending',
    'criteria',
  ];
  const rows = [header.map((cell) => escapeCsv(cell)).join(',')];
  for (const trial of report.trials) {
    const run = trial.trial.latestRun;
    let passed: string | null = null;
    if (trial.scores.passed === true) {
      passed = 'pass';
    } else if (trial.scores.passed === false) {
      passed = 'fail';
    }
    const criteria = trial.scores.criteria
      .map((criterion) => `${criterion.criterionKey}:${criterion.effective?.score ?? ''}`)
      .join('; ');
    const row = [
      labels.get(trial.trial.participantId) ?? trial.trial.participantId,
      trial.trial.caseId,
      trial.trial.repeatIndex,
      trial.trial.id,
      run?.status ?? 'not_run',
      run?.attempt ?? null,
      trial.trial.runCount,
      trial.scores.score ?? null,
      passed,
      trial.scores.pending ? 'yes' : 'no',
      criteria,
    ];
    rows.push(row.map((cell) => escapeCsv(cell)).join(','));
  }
  return `${rows.join('\n')}\n`;
}

export function downloadEvalText(
  title: string,
  suffix: string,
  mimeType: string,
  text: string,
): void {
  const blob = new Blob([text], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `eval-${safeFileSlug(title)}-${suffix}`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
