import { useState } from 'react';
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { formatTokenCount } from '@/entities/session';
import type { UsageGroupRow } from '@/entities/usage';
import { formatDayKey } from '@/shared/lib/format-clock';
import { formatUsd } from '@/shared/lib/format-price';
import {
  type ChartConfig,
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from '@/shared/ui/chart';
import { SettingsSection } from '@/shared/ui/settings-kit';
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group';
import {
  groupAllowedForDays,
  USAGE_GROUP_OPTIONS,
  type UsageTimeGroup,
} from '../model/usage-filters';

type Metric = 'tokens' | 'cost';

const TOKEN_CONFIG = {
  uncachedInputTokens: { label: 'Input (uncached)', color: 'var(--chart-1)' },
  cacheReadTokens: { label: 'Cache read', color: 'var(--chart-3)' },
  cacheWriteTokens: { label: 'Cache write', color: 'var(--chart-4)' },
  outputTokens: { label: 'Output', color: 'var(--chart-2)' },
} satisfies ChartConfig;

const COST_CONFIG = {
  costUsd: { label: 'Cost', color: 'var(--chart-2)' },
} satisfies ChartConfig;

interface ChartPoint {
  key: string;
  uncachedInputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  costUsd: number;
}

export function UsageChart({
  rows,
  timeGroup,
  setTimeGroup,
  rangeDays,
  range,
}: {
  rows: UsageGroupRow[];
  timeGroup: UsageTimeGroup;
  setTimeGroup: (group: UsageTimeGroup) => void;
  rangeDays: number;
  range: { from: string; to: string; timezone: string };
}) {
  const [metric, setMetric] = useState<Metric>('tokens');
  const data = toPoints(rows);
  const config: ChartConfig = metric === 'tokens' ? TOKEN_CONFIG : COST_CONFIG;
  const groupOptions = USAGE_GROUP_OPTIONS.filter((option) =>
    groupAllowedForDays(option.value, rangeDays),
  );
  return (
    <SettingsSection
      label={metric === 'cost' ? `Cost by ${timeGroup}` : `Tokens by ${timeGroup}`}
      description={`${formatDayKey(range.from.slice(0, 10))} – ${formatDayKey(range.to.slice(0, 10))} · ${range.timezone} · reasoning is part of output, cache is part of input.`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {groupOptions.length > 1 ? (
            <ToggleGroup
              variant="segment"
              value={[timeGroup]}
              onValueChange={(next) => {
                const picked = next[0];
                const found = USAGE_GROUP_OPTIONS.find((option) => option.value === picked);
                if (found !== undefined) {
                  setTimeGroup(found.value);
                }
              }}
              data-testid="usage-group-toggle"
            >
              {groupOptions.map((option) => (
                <ToggleGroupItem key={option.value} value={option.value}>
                  {option.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          ) : null}
          <ToggleGroup
            variant="segment"
            value={[metric]}
            onValueChange={(next) => {
              const picked = next[0];
              if (picked === 'tokens' || picked === 'cost') {
                setMetric(picked);
              }
            }}
            data-testid="usage-metric-toggle"
          >
            <ToggleGroupItem value="tokens">Tokens</ToggleGroupItem>
            <ToggleGroupItem value="cost">Cost</ToggleGroupItem>
          </ToggleGroup>
        </div>
      }
    >
      {data.length === 0 ? (
        <div className="flex h-64 items-center justify-center rounded-lg border text-muted-foreground text-sm">
          No usage in this range.
        </div>
      ) : (
        <ChartContainer config={config} className="aspect-auto h-64 w-full">
          <AreaChart data={data} margin={{ left: -16, right: 0 }}>
            <defs>
              {Object.keys(config).map((seriesKey) => (
                <linearGradient
                  key={seriesKey}
                  id={`fill-${seriesKey}`}
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop offset="5%" stopColor={`var(--color-${seriesKey})`} stopOpacity={0.8} />
                  <stop offset="95%" stopColor={`var(--color-${seriesKey})`} stopOpacity={0.1} />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="key"
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              minTickGap={32}
              tickFormatter={(value: string) => tickFormatterFor(timeGroup)(value)}
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              width={56}
              tickFormatter={(value: number) =>
                metric === 'cost' ? formatUsd(value) : formatTokenCount(value)
              }
            />
            <ChartTooltip
              cursor={false}
              content={
                <ChartTooltipContent
                  indicator="dot"
                  formatter={(value, name) => (
                    <div className="flex w-full items-center justify-between gap-4">
                      <span className="text-muted-foreground">
                        {config[name ?? '']?.label ?? name}
                      </span>
                      <span className="font-medium font-mono text-foreground tabular-nums">
                        {metric === 'cost'
                          ? formatUsd(Number(value))
                          : formatTokenCount(Number(value))}
                      </span>
                    </div>
                  )}
                />
              }
            />
            {metric === 'tokens' ? (
              <>
                {Object.keys(TOKEN_CONFIG).map((seriesKey) => (
                  <Area
                    key={seriesKey}
                    dataKey={seriesKey}
                    type="monotone"
                    fill={`url(#fill-${seriesKey})`}
                    stroke={`var(--color-${seriesKey})`}
                    stackId="tokens"
                  />
                ))}
                <ChartLegend content={<ChartLegendContent />} />
              </>
            ) : (
              <Area
                dataKey="costUsd"
                type="monotone"
                fill="url(#fill-costUsd)"
                stroke="var(--color-costUsd)"
              />
            )}
          </AreaChart>
        </ChartContainer>
      )}
    </SettingsSection>
  );
}

function toPoints(rows: UsageGroupRow[]): ChartPoint[] {
  return rows
    .map((row) => ({
      key: row.key ?? '—',
      uncachedInputTokens: row.uncachedInputTokens,
      cacheReadTokens: row.cacheReadTokens,
      cacheWriteTokens: row.cacheWriteTokens,
      outputTokens: row.outputTokens,
      costUsd: row.costUsd,
    }))
    .sort((left, right) => left.key.localeCompare(right.key));
}

function tickFormatterFor(timeGroup: 'day' | 'hour' | 'minute'): (value: string) => string {
  if (timeGroup === 'day') {
    return (value) => formatDayKey(value);
  }
  if (timeGroup === 'hour') {
    return (value) => value.slice(5, 13);
  }
  return (value) => value.slice(11, 16);
}
