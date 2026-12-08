import { formatCount, formatTokenCount } from '@/entities/session';
import type { UsageReport } from '@/entities/usage';
import { formatUsd } from '@/shared/lib/format-price';

export function UsageKpis({ report }: { report: UsageReport }) {
  const { totals, pricing } = report;
  const pricedCalls = totals.calls - totals.unpricedCalls;
  const cacheShare =
    totals.inputTokens > 0 ? (totals.cachedInputTokens / totals.inputTokens) * 100 : 0;
  const avgCall = totals.calls > 0 ? totals.costUsd / totals.calls : 0;
  const avgRun = totals.runs > 0 ? totals.costUsd / totals.runs : 0;
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6" data-testid="usage-kpis">
      <Kpi
        label="Total cost"
        value={formatUsd(totals.costUsd)}
        hint={
          totals.unpricedCalls > 0
            ? `${totals.unpricedCalls} calls without a price`
            : 'All calls priced'
        }
        tone={totals.unpricedCalls > 0 ? 'warn' : 'default'}
      />
      <Kpi
        label="Tokens"
        value={formatTokenCount(totals.totalTokens)}
        hint={`${formatTokenCount(totals.cachedInputTokens)} cached input · ${formatTokenCount(totals.reasoningTokens)} reasoning in output`}
      />
      <Kpi
        label="Calls / runs"
        value={`${formatCount(totals.calls)} / ${formatCount(totals.runs)}`}
        hint="Model calls / distinct runs"
      />
      <Kpi
        label="Cache share"
        value={`${cacheShare.toFixed(cacheShare >= 10 ? 0 : 1)}%`}
        hint="Cached input tokens / input tokens"
      />
      <Kpi label="Avg cost" value={formatUsd(avgCall)} hint={`${formatUsd(avgRun)} per run`} />
      <Kpi
        label="Price coverage"
        value={totals.calls > 0 ? `${Math.round((pricedCalls / totals.calls) * 100)}%` : '—'}
        hint={`${pricing.catalogCalls} catalog · ${pricing.manualCalls} manual · ${pricing.providerCalls} provider`}
        tone={totals.unpricedCalls > 0 ? 'warn' : 'default'}
      />
    </div>
  );
}

function Kpi({
  label,
  value,
  hint,
  tone = 'default',
}: {
  label: string;
  value: string;
  hint: string;
  tone?: 'default' | 'warn';
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-lg border bg-card px-3 py-2.5">
      <span className="text-muted-foreground text-xs">{label}</span>
      <span
        className={
          tone === 'warn'
            ? 'font-heading font-semibold text-lg text-status-warn tabular-nums'
            : 'font-heading font-semibold text-lg tabular-nums'
        }
      >
        {value}
      </span>
      <span className="truncate text-muted-foreground text-xs" title={hint}>
        {hint}
      </span>
    </div>
  );
}
