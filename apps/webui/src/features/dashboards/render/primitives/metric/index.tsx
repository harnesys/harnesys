import type { LucideIcon } from 'lucide-react';
import { SparklesIcon } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import { asNumeric, asText } from '../coerce';
import type { PrimitiveComponentProps } from '../primitive-props';
import { WidgetEmptyState } from '../states';
import { asMetricFormat, formatMetricValue } from './format';

export const MetricIcon: LucideIcon = SparklesIcon;

export type { MetricFormat } from './format';

function trendClass(delta: number): string {
  if (delta > 0) {
    return 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400';
  }
  return delta < 0
    ? 'bg-destructive/12 text-destructive'
    : 'bg-foreground/[0.06] text-muted-foreground';
}

function trendArrow(delta: number): string | null {
  if (delta > 0) {
    return '▲';
  }
  return delta < 0 ? '▼' : null;
}

function Sparkline({ values }: { values: number[] }): ReactNode {
  const gradientId = `spark-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  if (values.length === 0) {
    return null;
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const flat = max === min;
  const range = flat ? 1 : max - min;
  const points =
    values.length === 1
      ? '0,15 100,15'
      : values
          .map((value, index) => {
            const x = (index / (values.length - 1)) * 100;
            const y = flat ? 15 : 28 - ((value - min) / range) * 24;
            return `${x.toFixed(1)},${y.toFixed(1)}`;
          })
          .join(' ');
  return (
    <svg
      viewBox="0 0 100 30"
      preserveAspectRatio="none"
      className="h-full max-h-16 min-h-6 w-full text-live"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.28" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`0,30 ${points} 100,30`} fill={`url(#${gradientId})`} />
      <polyline
        points={points}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function MetricPrimitive({ props }: PrimitiveComponentProps): ReactNode {
  const value = asNumeric(props.value);
  if (value === undefined) {
    return <WidgetEmptyState message="Metric has no value" />;
  }
  const label = asText(props.label);
  const delta = asNumeric(props.delta);
  const deltaLabel = asText(props.deltaLabel);
  const format = asMetricFormat(props.format);
  const digits = props.digits;
  const sparkline = Array.isArray(props.sparkline)
    ? props.sparkline
        .map((entry) => asNumeric(entry))
        .filter((entry): entry is number => entry !== undefined)
    : [];

  return (
    <div className="flex h-full w-full flex-col justify-center gap-1.5 overflow-hidden p-1">
      {label ? (
        <div className="truncate font-medium text-muted-foreground text-xs">{label}</div>
      ) : null}
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="truncate font-semibold text-[2rem] tabular-nums leading-none tracking-[-0.03em]">
          {formatMetricValue(value, format, digits)}
        </span>
        {delta !== undefined ? (
          <span
            className={`inline-flex min-w-0 items-center gap-1 rounded-full px-1.5 py-0.5 font-medium text-[10px] leading-none ${trendClass(delta)}`}
          >
            <span className="shrink-0 tabular-nums">
              {trendArrow(delta) ? `${trendArrow(delta)} ` : null}
              {formatMetricValue(Math.abs(delta), format, digits)}
            </span>
            {deltaLabel ? (
              <span className="truncate font-normal opacity-70">{deltaLabel}</span>
            ) : null}
          </span>
        ) : null}
      </div>
      {sparkline.length > 0 ? (
        <div className="min-h-0 flex-1 pt-1">
          <Sparkline values={sparkline} />
        </div>
      ) : null}
    </div>
  );
}
