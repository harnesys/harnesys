import { describe, expect, test } from 'bun:test';
import { formatMetricValue } from './format';

describe('formatMetricValue', () => {
  test('currency keeps two decimals by default and honours digits', () => {
    expect(formatMetricValue(12, 'currency')).toContain('12.00');
    const precise = formatMetricValue(0.0123, 'currency', 4);
    expect(precise).toContain('0.0123');
    expect(precise).not.toContain('0.00');
  });

  test('digits apply to other formats without changing omitted defaults', () => {
    expect(formatMetricValue(1234.5, 'number')).toContain('1,234.5');
    expect(formatMetricValue(1234.567, 'number', 0)).not.toContain('.');
    expect(formatMetricValue(0.42, 'percent', 2)).toContain('42%');
  });
});
