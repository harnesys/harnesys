import {
  type EvalBench,
  type EvalBenchResult,
  type EvalBenchStatus,
  type EvalParticipantView,
  type EvalRunError,
  type EvalRunStats,
  type EvalRunStatus,
  type EvalRunView,
  type EvalStreamEvent,
  type EvalVerdictOutcome,
  isTerminalEvalStreamEvent,
} from '@harnesys/contracts';
import { formatDuration } from '@/entities/session';
import { formatUsd } from '@/shared/lib/format-price';
import { formatTokenCount } from '@/shared/lib/format-tokens';

export function isEvalLabExperiment(
  bench: Pick<EvalBench, 'suite' | 'repeatCount'>,
  participants: readonly Pick<EvalParticipantView, 'target'>[],
): boolean {
  return (
    bench.suite !== null ||
    bench.repeatCount > 1 ||
    participants.some((participant) => participant.target.kind === 'variant')
  );
}

export function benchStatusLabel(status: EvalBenchStatus): string {
  if (status === 'draft') {
    return 'Draft';
  }
  if (status === 'running') {
    return 'Running';
  }
  return 'Completed';
}

export function benchStatusBadgeClass(status: EvalBenchStatus): string {
  if (status === 'running') {
    return 'border-live/30 bg-live/10 text-live';
  }
  if (status === 'completed') {
    return 'border-status-ok/30 bg-status-ok/10 text-status-ok';
  }
  return 'text-muted-foreground';
}

export function runStatusLabel(status: EvalRunStatus | null): string {
  if (status === null) {
    return 'Not run';
  }
  if (status === 'queued') {
    return 'Queued';
  }
  if (status === 'pending') {
    return 'Pending';
  }
  if (status === 'running') {
    return 'Running';
  }
  if (status === 'completed') {
    return 'Completed';
  }
  if (status === 'failed') {
    return 'Failed';
  }
  if (status === 'cancelled') {
    return 'Cancelled';
  }
  if (status === 'timed_out') {
    return 'Timed out';
  }
  return 'Unknown';
}

export function runStatusBadgeClass(status: EvalRunStatus | null): string {
  if (status === 'running' || status === 'pending') {
    return 'border-live/30 bg-live/10 text-live';
  }
  if (status === 'queued') {
    return 'border-status-warn/30 bg-status-warn/10 text-status-warn';
  }
  if (status === 'completed') {
    return 'border-status-ok/30 bg-status-ok/10 text-status-ok';
  }
  if (status === 'failed' || status === 'timed_out') {
    return 'border-destructive/30 bg-destructive/10 text-destructive';
  }
  return 'text-muted-foreground';
}

export function verdictOutcomeLabel(outcome: EvalVerdictOutcome): string {
  if (outcome === 'pending') {
    return 'Pending';
  }
  if (outcome === 'winner') {
    return 'Winner';
  }
  if (outcome === 'tie') {
    return 'Tie';
  }
  return 'Inconclusive';
}

export function verdictSummaryText(outcome: EvalVerdictOutcome): string {
  if (outcome === 'winner') {
    return 'Winner selected';
  }
  return verdictOutcomeLabel(outcome);
}

export function formatWallTime(ms: number | null): string {
  return ms === null ? '—' : formatDuration(ms);
}

export function formatNullableTokens(value: number | null): string {
  return value === null ? '—' : formatTokenCount(value);
}

export function formatStatsCost(stats: EvalRunStats | null): string {
  if (stats === null || stats.costBasis === 'unavailable' || stats.costUsd === null) {
    return 'n/a';
  }
  return `${formatUsd(stats.costUsd)} ${stats.costBasis}`;
}

export function formatStatsTokens(stats: EvalRunStats | null): string {
  if (stats === null) {
    return 'In — · Out —';
  }
  return `In ${formatNullableTokens(stats.inputTokens)} · Out ${formatNullableTokens(stats.outputTokens)}`;
}

export function formatStatsCache(stats: EvalRunStats | null): string {
  if (stats === null) {
    return '—';
  }
  const read = formatNullableTokens(stats.cacheReadTokens);
  const write = formatNullableTokens(stats.cacheWriteTokens);
  return `${read}/${write}`;
}

export function terminalRunStatus(event: EvalStreamEvent | null): EvalRunStatus | null {
  if (event === null || !isTerminalEvalStreamEvent(event)) {
    return null;
  }
  if (event.type === 'run.completed') {
    return 'completed';
  }
  if (event.type === 'run.failed') {
    return 'failed';
  }
  if (event.type === 'run.cancelled') {
    return 'cancelled';
  }
  if (event.type === 'run.timedOut') {
    return 'timed_out';
  }
  return null;
}

export function evalRunError(
  run: EvalRunView | null,
  terminal: EvalStreamEvent | null,
): EvalRunError | null {
  if (run?.error) {
    return run.error;
  }
  if (terminal?.type === 'run.failed') {
    return { code: terminal.code, message: terminal.message };
  }
  if (terminal?.type === 'run.cancelled') {
    return { code: 'cancelled', message: terminal.reason };
  }
  if (terminal?.type === 'run.timedOut') {
    return { code: 'timed_out', message: terminal.reason };
  }
  return null;
}

export function downloadEvalResult(result: EvalBenchResult): void {
  const slug =
    result.bench.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'bench';
  const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `eval-${slug}-${result.bench.id}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
