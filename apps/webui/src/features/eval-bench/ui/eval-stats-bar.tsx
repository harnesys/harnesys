import type { EvalRunStats, EvalRunView, EvalStreamEvent } from '@harnesys/contracts';
import { ChevronDownIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatUsd } from '@/shared/lib/format-price';
import { Button } from '@/shared/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import {
  formatNullableTokens,
  formatStatsCache,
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

function mainCost(stats: EvalRunStats | null): string | null {
  if (stats === null || stats.costBasis === 'unavailable' || stats.costUsd === null) {
    return null;
  }
  return `${formatUsd(stats.costUsd)} ${stats.costBasis}`;
}

function StatCell({ label, value }: { label: string; value: string }) {
  return (
    <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
      <span className="text-muted-foreground/70">{label}</span>
      <span className="font-medium text-foreground/85 tabular-nums">{value}</span>
    </span>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-[11px]">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium text-foreground/85 tabular-nums">{value}</span>
    </div>
  );
}

export function EvalStatsBar({
  run,
  liveStats,
  terminal,
  showTrialMeta: showTrialMetaEnabled,
}: {
  run: EvalRunView;
  liveStats: EvalRunStats | null;
  terminal: EvalStreamEvent | null;
  showTrialMeta: boolean;
}) {
  const stats = liveStats ?? run.stats ?? null;
  const status = run.status ?? terminalRunStatus(terminal);
  const running = status === 'pending' || status === 'running';
  const wallTime = useLiveWallTime(
    run.startedAt ?? null,
    running,
    stats?.wallTimeMs ?? run.wallTimeMs ?? null,
  );
  const showTrialMeta =
    showTrialMetaEnabled && (run.caseId !== null || run.trialId !== null || run.repeatIndex > 1);
  const cost = mainCost(stats);
  const mainCells: Array<{ label: string; value: string }> = [];
  if (wallTime !== null) {
    mainCells.push({ label: 'Time', value: formatWallTime(wallTime) });
  }
  if (stats !== null) {
    mainCells.push({ label: 'Steps', value: String(stats.steps) });
    mainCells.push({ label: 'Tokens', value: formatStatsTokens(stats) });
    if (cost !== null) {
      mainCells.push({ label: 'Cost', value: cost });
    }
  }

  return (
    <div
      className="flex flex-col gap-1.5 border-border/50 border-t bg-muted/20 px-3 py-2"
      data-testid="eval-stats-bar"
    >
      {showTrialMeta ? (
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
        {mainCells.length > 0 ? (
          mainCells.map((cell) => (
            <StatCell key={cell.label} label={cell.label} value={cell.value} />
          ))
        ) : (
          <span className="text-muted-foreground">Waiting for stats…</span>
        )}
        {stats !== null ? (
          <Popover>
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="ml-auto h-5 gap-0.5 px-1 text-[10px] text-muted-foreground"
                  title="More run stats"
                  aria-label="More run stats"
                />
              }
            >
              Details
              <ChevronDownIcon className="size-3" />
            </PopoverTrigger>
            <PopoverContent side="top" align="end" className="w-56 p-3">
              <div className="flex flex-col gap-1.5">
                <DetailRow label="Tool calls" value={String(stats.toolCalls)} />
                <DetailRow label="Tool errors" value={String(stats.toolErrors)} />
                <DetailRow label="Cache" value={formatStatsCache(stats)} />
                <DetailRow label="Reasoning" value={formatNullableTokens(stats.reasoningTokens)} />
              </div>
            </PopoverContent>
          </Popover>
        ) : null}
      </div>
    </div>
  );
}
