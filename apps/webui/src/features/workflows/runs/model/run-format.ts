import type {
  WorkflowAttempt,
  WorkflowRun,
  WorkflowRunUsage,
  WorkflowStep,
  WorkflowStepStatus,
} from '@harnesys/contracts';
import { formatWorkflowDuration } from '../../common/model/step-status';

export interface RunProgressSummary {
  total: number;
  done: number;
  ok: number;
  failed: number;
  running: number;
  waiting: number;
  queued: number;
  skipped: number;
  cancelled: number;
  indeterminate: number;
  percent: number;
}

export interface RunUsageTotals {
  costUsd: number;
  tokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  attempts: number;
}

const EMPTY_SUMMARY: RunProgressSummary = {
  total: 0,
  done: 0,
  ok: 0,
  failed: 0,
  running: 0,
  waiting: 0,
  queued: 0,
  skipped: 0,
  cancelled: 0,
  indeterminate: 0,
  percent: 0,
};

function finiteNonNegative(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return value;
}

export function formatWorkflowUsd(value: number | null | undefined): string {
  const amount = finiteNonNegative(value);
  if (amount === null) {
    return '—';
  }
  if (amount === 0) {
    return '$0.00';
  }
  if (amount < 0.01) {
    return `$${amount.toFixed(4)}`;
  }
  if (amount < 1) {
    return `$${amount.toFixed(3)}`;
  }
  return `$${amount.toFixed(2)}`;
}

export function formatInteger(value: number | null | undefined): string {
  const amount = finiteNonNegative(value);
  if (amount === null) {
    return '—';
  }
  return Math.round(amount)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatCompactCount(value: number | null | undefined): string {
  const amount = finiteNonNegative(value);
  if (amount === null) {
    return '—';
  }
  if (amount < 1000) {
    return `${Math.round(amount)}`;
  }
  if (amount < 1_000_000) {
    return `${(amount / 1000).toFixed(amount < 10_000 ? 1 : 0)}K`;
  }
  return `${(amount / 1_000_000).toFixed(1)}M`;
}

export function formatTokenCount(value: number | null | undefined): string {
  return formatInteger(value);
}

export function formatCacheTokens(
  read: number | null | undefined,
  write: number | null | undefined,
): string {
  return `${formatCompactCount(read)} read / ${formatCompactCount(write)} write`;
}

export function formatBytes(bytes: number | null | undefined): string {
  const amount = finiteNonNegative(bytes);
  if (amount === null) {
    return '—';
  }
  if (amount < 1024) {
    return `${Math.round(amount)} B`;
  }
  if (amount < 1024 * 1024) {
    return `${(amount / 1024).toFixed(1)} KB`;
  }
  return `${(amount / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatPercent(value: number | null | undefined): string {
  const amount = finiteNonNegative(value);
  if (amount === null) {
    return '—';
  }
  return `${Math.round(Math.min(100, amount))}%`;
}

export function formatRunDuration(ms: number | null | undefined): string {
  return formatWorkflowDuration(ms);
}

export function formatRunDurationBetween(
  startedAt: string | null | undefined,
  endedAt: string | null | undefined,
  now: number = Date.now(),
): string {
  if (startedAt === null || startedAt === undefined) {
    return '—';
  }
  const start = Date.parse(startedAt);
  if (Number.isNaN(start)) {
    return '—';
  }
  const end = endedAt === null || endedAt === undefined ? now : Date.parse(endedAt);
  if (Number.isNaN(end)) {
    return '—';
  }
  return formatRunDuration(Math.max(0, end - start));
}

export function formatTimestamp(value: string | null | undefined): string {
  if (value === null || value === undefined || value.length === 0) {
    return '—';
  }
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) {
    return value;
  }
  return new Date(parsed)
    .toISOString()
    .replace('T', ' ')
    .replace(/\.\d{3}Z$/, 'Z');
}

export function shortId(value: string, length = 8): string {
  if (value.length <= length) {
    return value;
  }
  return `${value.slice(0, length)}…`;
}

function countStatus(summary: RunProgressSummary, status: WorkflowStepStatus): void {
  switch (status) {
    case 'ok':
      summary.ok += 1;
      break;
    case 'failed':
      summary.failed += 1;
      break;
    case 'running':
      summary.running += 1;
      break;
    case 'waiting':
    case 'waiting_capacity':
      summary.waiting += 1;
      break;
    case 'queued':
      summary.queued += 1;
      break;
    case 'skipped':
      summary.skipped += 1;
      break;
    case 'cancelled':
      summary.cancelled += 1;
      break;
    case 'indeterminate':
      summary.indeterminate += 1;
      break;
    default:
      break;
  }
}

export function summarizeRunSteps(steps: readonly WorkflowStep[]): RunProgressSummary {
  if (steps.length === 0) {
    return { ...EMPTY_SUMMARY };
  }
  const summary: RunProgressSummary = { ...EMPTY_SUMMARY, total: steps.length };
  for (const step of steps) {
    countStatus(summary, step.status);
  }
  summary.done =
    summary.ok + summary.failed + summary.skipped + summary.cancelled + summary.indeterminate;
  summary.percent = Math.round((summary.done / summary.total) * 100);
  return summary;
}

export function sumAttemptUsage(attempts: readonly WorkflowAttempt[] | undefined): RunUsageTotals {
  const totals: RunUsageTotals = {
    costUsd: 0,
    tokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    attempts: 0,
  };
  for (const attempt of attempts ?? []) {
    totals.attempts += 1;
    totals.costUsd += finiteNonNegative(attempt.costUsd) ?? 0;
    totals.tokens += finiteNonNegative(attempt.tokens) ?? 0;
    totals.cacheReadTokens += finiteNonNegative(attempt.cacheReadTokens) ?? 0;
    totals.cacheWriteTokens += finiteNonNegative(attempt.cacheWriteTokens) ?? 0;
  }
  totals.costUsd = Math.round(totals.costUsd * 1_000_000) / 1_000_000;
  return totals;
}

export function runUsageOf(run: WorkflowRun | null | undefined): WorkflowRunUsage {
  return (
    run?.usage ?? {
      usd: 0,
      tokens: 0,
      steps: 0,
      agentCalls: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    }
  );
}

export function formatUsageCostLine(run: WorkflowRun | null | undefined): string {
  const usage = runUsageOf(run);
  return `${formatWorkflowUsd(usage.usd)} · ${formatCompactCount(usage.tokens)} tokens`;
}

export function formatRunStatusError(run: WorkflowRun | null | undefined): string | null {
  if (run?.error === null || run?.error === undefined) {
    return null;
  }
  return `${run.error.code}: ${run.error.message}`;
}
