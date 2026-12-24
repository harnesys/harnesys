import type { LucideIcon } from 'lucide-react';
import { LineChartIcon } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import type { MouseHandlerDataParam } from 'recharts';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  XAxis,
  YAxis,
} from 'recharts';
import type { ChartConfig } from '@/shared/ui/chart';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '@/shared/ui/chart';
import { asNumeric, asRecordArray, asString } from '../coerce';
import type { PrimitiveComponentProps } from '../primitive-props';
import { WidgetEmptyState } from '../states';

export const ChartIcon: LucideIcon = LineChartIcon;

const PALETTE = [
  'var(--chart-1)',
  'var(--status-info)',
  'var(--status-ok)',
  'var(--status-warn)',
  'var(--status-violet)',
  'var(--chart-2)',
];

interface ChartSeries {
  key: string;
  color: string;
}

type ChartRow = Record<string, unknown>;

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((entry): entry is string => typeof entry === 'string' && entry !== '');
}

function colorOf(colors: string[], index: number): string {
  return colors[index] ?? PALETTE[index % PALETTE.length] ?? 'var(--chart-1)';
}

function rowKeys(rows: ChartRow[], excluded: string): string[] {
  const keys = new Set<string>();
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (key !== excluded) {
        keys.add(key);
      }
    }
  }
  return [...keys];
}

function numericKeys(rows: ChartRow[], keys: string[]): string[] {
  return keys.filter((key) => rows.some((row) => asNumeric(row[key]) !== undefined));
}

function declaredKeysOf(explicit: string[], single: string | undefined): string[] | undefined {
  if (explicit.length > 0) {
    return explicit;
  }
  if (single !== undefined) {
    return [single];
  }
  return undefined;
}

function chartIndexOf(raw: number | string | null | undefined): number | undefined {
  if (typeof raw === 'number') {
    return Number.isInteger(raw) ? raw : undefined;
  }
  if (typeof raw === 'string' && raw.trim() !== '') {
    const parsed = Number(raw);
    return Number.isInteger(parsed) ? parsed : undefined;
  }
  return undefined;
}

export function ChartPrimitive({ props, emit }: PrimitiveComponentProps): ReactNode {
  const gradientBase = `chart-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const rows = asRecordArray(props.data);
  if (rows.length === 0) {
    return <WidgetEmptyState message="No chart data" />;
  }
  const kind = asString(props.kind) ?? 'line';
  const xKey = asString(props.xKey) || 'name';
  const colors = stringList(props.colors);
  const explicitKeys = stringList(props.yKeys);
  const singleKey = asString(props.yKey);
  const declaredKeys = declaredKeysOf(explicitKeys, singleKey);
  const yKeys = numericKeys(rows, [...new Set(declaredKeys ?? rowKeys(rows, xKey))]);
  if (yKeys.length === 0) {
    return <WidgetEmptyState message="No numeric values to chart" />;
  }

  const emitPoint = (index: number): void => {
    if (!Number.isInteger(index) || index < 0 || index >= rows.length) {
      return;
    }
    const point = rows[index];
    if (point !== undefined) {
      emit('pointClick', { point, index });
    }
  };
  const onChartClick = (state: MouseHandlerDataParam): void => {
    const index = chartIndexOf(state.activeTooltipIndex ?? state.activeIndex);
    if (index !== undefined) {
      emitPoint(index);
    }
  };

  const series: ChartSeries[] = yKeys.map((key, index) => ({ key, color: colorOf(colors, index) }));
  const chartConfig: ChartConfig = {};
  for (const entry of series) {
    chartConfig[entry.key] = { label: entry.key, color: entry.color };
  }
  const chartRows = rows.map((row) => {
    const next: ChartRow = { ...row };
    for (const key of yKeys) {
      next[key] = asNumeric(row[key]) ?? null;
    }
    return next;
  });

  const defs = (fadeBottom: number): ReactNode => (
    <defs>
      {series.map((entry, index) => (
        <linearGradient key={entry.key} id={`${gradientBase}-${index}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" style={{ stopColor: entry.color, stopOpacity: 0.95 }} />
          <stop offset="100%" style={{ stopColor: entry.color, stopOpacity: fadeBottom }} />
        </linearGradient>
      ))}
    </defs>
  );
  const grid = (
    <CartesianGrid
      vertical={false}
      stroke="var(--border)"
      strokeOpacity={0.5}
      strokeDasharray="3 6"
    />
  );
  const xAxis = (
    <XAxis
      dataKey={xKey}
      tickLine={false}
      axisLine={false}
      minTickGap={24}
      tick={{ fontSize: 10 }}
      tickMargin={8}
    />
  );
  const yAxis = (
    <YAxis tickLine={false} axisLine={false} width={36} tick={{ fontSize: 10 }} tickMargin={4} />
  );
  const chartMargin = { top: 8, right: 4, left: -10, bottom: 0 };

  let chart: ReactNode;
  if (kind === 'pie') {
    const valueKey = yKeys[0];
    if (valueKey === undefined) {
      return <WidgetEmptyState message="No numeric values to chart" />;
    }
    chart = (
      <PieChart>
        <ChartTooltip content={<ChartTooltipContent hideLabel />} />
        <Pie
          data={rows.map((row) => ({
            ...row,
            [valueKey]: Math.max(asNumeric(row[valueKey]) ?? 0, 0),
          }))}
          dataKey={valueKey}
          nameKey={xKey}
          innerRadius="62%"
          outerRadius="88%"
          paddingAngle={3}
          cornerRadius={6}
          stroke="none"
          onClick={(_entry, index) => {
            emitPoint(index);
          }}
        >
          {rows.map((_row, index) => (
            <Cell key={index} fill={colorOf(colors, index)} />
          ))}
        </Pie>
      </PieChart>
    );
  } else if (kind === 'bar') {
    chart = (
      <BarChart data={chartRows} margin={chartMargin} onClick={onChartClick}>
        {defs(0.35)}
        {grid}
        {xAxis}
        {yAxis}
        <ChartTooltip
          cursor={{ fill: 'var(--foreground)', fillOpacity: 0.04 }}
          content={<ChartTooltipContent />}
        />
        {series.map((entry, index) => (
          <Bar
            key={entry.key}
            dataKey={entry.key}
            fill={`url(#${gradientBase}-${index})`}
            radius={[7, 7, 2, 2]}
            maxBarSize={36}
          />
        ))}
      </BarChart>
    );
  } else if (kind === 'area') {
    chart = (
      <AreaChart data={chartRows} margin={chartMargin} onClick={onChartClick}>
        {defs(0)}
        {grid}
        {xAxis}
        {yAxis}
        <ChartTooltip content={<ChartTooltipContent />} />
        {series.map((entry, index) => (
          <Area
            key={entry.key}
            dataKey={entry.key}
            type="monotone"
            stroke={entry.color}
            fill={`url(#${gradientBase}-${index})`}
            fillOpacity={1}
            strokeWidth={2}
            dot={chartRows.length < 2}
            activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--card)' }}
          />
        ))}
      </AreaChart>
    );
  } else {
    chart = (
      <LineChart data={chartRows} margin={chartMargin} onClick={onChartClick}>
        {grid}
        {xAxis}
        {yAxis}
        <ChartTooltip content={<ChartTooltipContent />} />
        {series.map((entry) => (
          <Line
            key={entry.key}
            dataKey={entry.key}
            type="monotone"
            stroke={entry.color}
            strokeWidth={2}
            dot={chartRows.length < 2}
            activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--card)' }}
          />
        ))}
      </LineChart>
    );
  }

  return (
    <div className="h-full min-h-0 w-full overflow-hidden">
      <ChartContainer config={chartConfig} className="aspect-auto h-full w-full">
        {chart}
      </ChartContainer>
    </div>
  );
}
