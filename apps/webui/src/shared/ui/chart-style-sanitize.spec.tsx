import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { ChartStyle } from './chart';
import {
  buildChartStyleCss,
  sanitizeChartCssColor,
  sanitizeChartCssKey,
} from './chart-style-sanitize';

describe('ChartStyle CSS injection protection', () => {
  test('accepts safe CSS color formats and keys used by ChartPrimitive and UsageChart', () => {
    expect(sanitizeChartCssKey('uncachedInputTokens')).toBe('uncachedInputTokens');
    expect(sanitizeChartCssKey('series_1-total')).toBe('series_1-total');

    expect(sanitizeChartCssColor('#fff')).toBe('#fff');
    expect(sanitizeChartCssColor('#1a2b3c')).toBe('#1a2b3c');
    expect(sanitizeChartCssColor('#1a2b3c80')).toBe('#1a2b3c80');
    expect(sanitizeChartCssColor('var(--chart-1)')).toBe('var(--chart-1)');
    expect(sanitizeChartCssColor('var(--status-info)')).toBe('var(--status-info)');
    expect(sanitizeChartCssColor('rgb(10, 20, 30)')).toBe('rgb(10, 20, 30)');
    expect(sanitizeChartCssColor('rgba(10, 20, 30, 0.5)')).toBe('rgba(10, 20, 30, 0.5)');
    expect(sanitizeChartCssColor('hsl(210 50% 40% / 0.8)')).toBe('hsl(210 50% 40% / 0.8)');
    expect(sanitizeChartCssColor('oklch(0.65 0.15 240)')).toBe('oklch(0.65 0.15 240)');
    expect(sanitizeChartCssColor('oklab(0.65 -0.1 0.1 / 80%)')).toBe('oklab(0.65 -0.1 0.1 / 80%)');
    expect(sanitizeChartCssColor('cornflowerblue')).toBe('cornflowerblue');
    expect(sanitizeChartCssColor('transparent')).toBe('transparent');
  });

  test('rejects CSS injection payloads in keys and colors', () => {
    expect(sanitizeChartCssKey('a; } body { color: red')).toBeNull();
    expect(sanitizeChartCssKey('foo bar')).toBeNull();
    expect(sanitizeChartCssKey('key</style>')).toBeNull();

    expect(
      sanitizeChartCssColor('red; } body { background: url(https://evil.example/leak) }'),
    ).toBeNull();
    expect(sanitizeChartCssColor('url(https://evil.example/a.png)')).toBeNull();
    expect(sanitizeChartCssColor('</style><script>alert(1)</script>')).toBeNull();
    expect(sanitizeChartCssColor('expression(alert(1))')).toBeNull();
    expect(sanitizeChartCssColor('var(--chart-1); background: red')).toBeNull();
    expect(sanitizeChartCssColor('var(--evil, url(https://evil.example))')).toBeNull();
    expect(sanitizeChartCssColor('not-a-real-color')).toBeNull();
  });

  test('ChartStyle strips malicious entries and omits style tag when none are valid', () => {
    const emptyHtml = renderToStaticMarkup(
      <ChartStyle
        id="chart-1"
        config={{
          'bad;key': { color: '#ff0000' },
          evil: { color: 'red; } body { display: none; }' },
        }}
      />,
    );
    expect(emptyHtml).toBe('');

    const badIdCss = buildChartStyleCss('chart-1] { display: none } [x=a', {
      ok: { color: '#112233' },
    });
    expect(badIdCss).toBeNull();

    const mixedHtml = renderToStaticMarkup(
      <ChartStyle
        id="chart-usage"
        config={{
          uncachedInputTokens: { label: 'Input', color: 'var(--chart-1)' },
          injected: { label: 'Bad', color: 'red; } body { background: url(https://evil) }' },
        }}
      />,
    );
    expect(mixedHtml).toContain('--color-uncachedInputTokens: var(--chart-1);');
    expect(mixedHtml).not.toContain('injected');
    expect(mixedHtml).not.toContain('evil');
    expect(mixedHtml).not.toContain('url(');
  });
});
