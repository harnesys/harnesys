import type { EvalJsonValue, EvalScorecard } from '@harnesys/contracts';
import { formatUsd } from '@/shared/lib/format-price';
import type { ScorecardDeterminismData, ScorecardOriginData } from './scorecard-view';

export function shortHash(hash: string): string {
  if (hash.startsWith('v1:')) {
    return `v1:${hash.slice(3, 13)}…`;
  }
  return hash.length > 14 ? `${hash.slice(0, 14)}…` : hash;
}

export function scorecardSuiteLabel(scorecard: { suiteKey: string; suiteVersion: number }): string {
  return `${scorecard.suiteKey} · v${scorecard.suiteVersion}`;
}

export function formatScorecardPercent(value: number | null): string {
  if (value === null) {
    return '—';
  }
  return `${Math.round(value * 100)}%`;
}

export function formatScorecardScore(
  score: { mean: number; median: number; stddev: number } | null,
): string {
  if (!score) {
    return '—';
  }
  return `${score.mean.toFixed(2)} ± ${score.stddev.toFixed(2)} (median ${score.median.toFixed(2)})`;
}

export function formatScorecardCost(
  cost: { usd: number | null; known: number; total: number; basis: string } | null,
): string {
  if (!cost) {
    return 'Not included';
  }
  const coverage = `${cost.known}/${cost.total} known`;
  if (cost.usd === null || cost.basis === 'unavailable') {
    return `n/a · ${cost.basis} · ${coverage}`;
  }
  return `${formatUsd(cost.usd)} ${cost.basis} · ${coverage}`;
}

export function formatDeterminism(determinism: ScorecardDeterminismData | null): string {
  if (!determinism) {
    return 'Not recorded in scorecard';
  }
  const parts: string[] = [];
  if (determinism.seed !== null) {
    parts.push(`seed ${determinism.seed}`);
  }
  if (determinism.temperature !== null) {
    parts.push(`temperature ${determinism.temperature}`);
  }
  if (determinism.note) {
    parts.push(determinism.note);
  }
  if (determinism.applied === false && !determinism.note) {
    parts.push('sampling determinism not applied');
  }
  return parts.length > 0 ? parts.join(' · ') : 'Recorded without details';
}

export function formatOrigin(origin: ScorecardOriginData | null): string {
  if (!origin) {
    return 'Not recorded in scorecard';
  }
  if (origin.kind !== 'agent') {
    return 'Published by a user';
  }
  const parts = [
    `Created by agent ${origin.agentId ? `${origin.agentId.slice(0, 8)}…` : 'unknown'}`,
  ];
  if (origin.threadId) {
    parts.push(`thread ${origin.threadId.slice(0, 8)}…`);
  }
  return parts.join(' · ');
}

export function scorecardDownloadFileName(scorecard: EvalScorecard): string {
  const source = scorecard.label || scorecard.suiteKey || 'scorecard';
  const slug =
    source
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'scorecard';
  return `eval-scorecard-${slug}-${scorecard.id}.json`;
}

export function downloadScorecardJson(scorecard: EvalScorecard): void {
  const blob = new Blob([JSON.stringify(scorecard, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = scorecardDownloadFileName(scorecard);
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function formatPayloadJson(value: EvalJsonValue): string {
  return JSON.stringify(value, null, 2);
}
