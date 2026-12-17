import type { EvalRunStats, EvalRunView, EvalStreamEvent } from '@harnesys/contracts';
import { useEffect, useState } from 'react';
import {
  evalRunError,
  formatNullableTokens,
  formatStatsCache,
  formatStatsCost,
  formatStatsTokens,
  formatWallTime,
  terminalRunStatus,
} from '../model/eval-format';

function useLiveWallTime(
  startedAt: string | null,
  running: boolean,
  fallbackMs: number | null,
): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running || !startedAt) {
      return;
    }
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [running, startedAt]);
  if (running && startedAt) {
    const started = Date.parse(startedAt);
    if (Number.isFinite(started)) {
      const elapsed = Math.max(0, now - started);
      return fallbackMs !== null ? Math.max(elapsed, fallbackMs) : elapsed;
    }
  }
  return fallbackMs;
}

function StatCell({ label, value }: { label: string; value: string }) {
  return (
    <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
      <span className="text-muted-foreground/70">{label}</span>
      <span className="font-medium text-foreground/85 tabular-nums">{value}</span>
    </span>
  );
}

export function EvalStatsBar({
  run,
  liveStats,
  terminal,
  showTrialMeta: showTrialMetaEnabled,
}: {
  run: EvalRunView | null;
  liveStats: EvalRunStats | null;
  terminal: EvalStreamEvent | null;
  showTrialMeta: boolean;
}) {
  const stats = liveStats ?? run?.stats ?? null;
  const status = run?.status ?? terminalRunStatus(terminal);
  const error = evalRunError(run, terminal);
  const running = status === 'pending' || status === 'running';
  const wallTime = useLiveWallTime(
    run?.startedAt ?? null,
    running,
    stats?.wallTimeMs ?? run?.wallTimeMs ?? null,
  );
  const steps = stats === null ? '—' : String(stats.steps);
  const toolCalls = stats === null ? '—' : String(stats.toolCalls);
  const toolErrors = stats === null ? '—' : String(stats.toolErrors);
  const showTrialMeta =
    showTrialMetaEnabled &&
    run !== null &&
    (run.caseId !== null || run.trialId !== null || run.repeatIndex > 1);

  return (
    <div
      className="flex flex-col gap-1.5 border-border/50 border-t bg-muted/20 px-3 py-2"
      data-testid="eval-stats-bar"
    >
      {error ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
          <span className="min-w-0 truncate font-mono text-[10px] text-destructive">
            {error.code}
          </span>
        </div>
      ) : null}
      {showTrialMeta && run ? (
        <div
          className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground"
          data-testid="eval-trial-meta"
        >
          <span>
            Case <span className="font-mono text-foreground/80">{run.caseId ?? 'default'}</span>
          </span>
          <span>
            Repeat{' '}
            <span className="font-medium text-foreground/80 tabular-nums">{run.repeatIndex}</span>
          </span>
          {run.trialId ? (
            <span title={run.trialId}>
              Trial <span className="font-mono text-foreground/80">{run.trialId.slice(0, 8)}</span>
            </span>
          ) : null}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
        <StatCell label="Time" value={formatWallTime(wallTime)} />
        <StatCell label="Steps" value={steps} />
        <StatCell label="Tools" value={toolCalls} />
        <StatCell label="Errors" value={toolErrors} />
        <StatCell label="Tokens" value={formatStatsTokens(stats)} />
        <StatCell label="Cache" value={formatStatsCache(stats)} />
        <StatCell label="Reasoning" value={formatNullableTokens(stats?.reasoningTokens ?? null)} />
        <StatCell label="Cost" value={formatStatsCost(stats)} />
      </div>
    </div>
  );
}
