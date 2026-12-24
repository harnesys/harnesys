export type MetricFormat = 'number' | 'percent' | 'currency' | 'compact';

const DEFAULT_DIGITS: Record<MetricFormat, number> = {
  number: 2,
  percent: 1,
  currency: 2,
  compact: 1,
};

export function asMetricFormat(value: unknown): MetricFormat | undefined {
  if (value === 'number' || value === 'percent' || value === 'currency' || value === 'compact') {
    return value;
  }
  return undefined;
}

function asDigits(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 10) {
    return undefined;
  }
  return value;
}

export function formatMetricValue(
  value: number,
  format: MetricFormat | undefined,
  digits?: unknown,
): string {
  const kind = format ?? 'number';
  const resolvedDigits = asDigits(digits);
  switch (kind) {
    case 'percent':
      return value.toLocaleString(undefined, {
        style: 'percent',
        maximumFractionDigits: resolvedDigits ?? DEFAULT_DIGITS.percent,
      });
    case 'currency':
      return value.toLocaleString(undefined, {
        style: 'currency',
        currency: 'USD',
        ...(resolvedDigits === undefined ? {} : { maximumFractionDigits: resolvedDigits }),
      });
    case 'compact':
      return value.toLocaleString(undefined, {
        notation: 'compact',
        maximumFractionDigits: resolvedDigits ?? DEFAULT_DIGITS.compact,
      });
    default:
      return value.toLocaleString(undefined, {
        maximumFractionDigits: resolvedDigits ?? DEFAULT_DIGITS.number,
      });
  }
}
