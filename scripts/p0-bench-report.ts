const MB = 1024 * 1024;
export const RSS_DELTA_LIMIT = 100 * MB;

export interface BenchStats {
  latenciesMs: number[];
  overshootMs: number[];
  eventLoopDelay: EventLoopDelay;
  rssBytes: number[];
  rejections: Map<string, number>;
  rejected: number;
  appends: number;
  eventsSent: number;
  eventsReturned: number;
  firstUnexpected?: unknown;
}

export interface Percentiles {
  p50: number;
  p95: number;
  p99: number;
  max: number;
}

interface AppendLatency extends Percentiles {
  count: number;
}

interface EventLoopDelay extends Percentiles {
  samples: number;
}

interface RejectionSummary {
  total: number;
  byCode: Record<string, number>;
}

interface RssSummary {
  first: number;
  min: number;
  max: number;
  last: number;
  delta: number;
}

interface ThroughputSummary {
  appends: number;
  eventsSent: number;
  eventsReturned: number;
  appendsPerSecond: number;
  eventsSentPerSecond: number;
  eventsReturnedPerSecond: number;
}

interface StorageSummary {
  rowsWritten: number;
  integrityCheck: string;
}

export interface BenchParams {
  minutes: number;
  agents: number;
  batch: number;
  seed: number;
  orgId: string;
  databasePath: string;
  profile: string;
}

export interface TargetCheck {
  name: string;
  target: string;
  actual: number | string;
  pass: boolean;
}

export interface BenchReport {
  params: BenchParams;
  durationMs: number;
  appendLatencyMs: AppendLatency;
  eventLoopDelayMs: EventLoopDelay;
  timerOvershootMs: EventLoopDelay;
  rejections: RejectionSummary;
  rssBytes: RssSummary;
  throughput: ThroughputSummary;
  storage: StorageSummary;
  targets: TargetCheck[];
  pass: boolean;
}

export interface ReportInput {
  params: BenchParams;
  stats: BenchStats;
  durationMs: number;
  rowsWritten: number;
  integrityCheck: string;
}

function percentile(sorted: number[], fraction: number): number {
  if (sorted.length === 0) {
    return 0;
  }
  const rank = Math.max(0, Math.ceil(fraction * sorted.length) - 1);
  return sorted[rank] ?? 0;
}

export function percentilesOf(values: number[]): Percentiles {
  const sorted = [...values].sort((left, right) => left - right);
  return {
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    p99: percentile(sorted, 0.99),
    max: sorted[sorted.length - 1] ?? 0,
  };
}

function rssSummary(samples: number[]): RssSummary {
  const first = samples[0] ?? 0;
  const last = samples[samples.length - 1] ?? 0;
  let min = first;
  let max = first;
  for (const sample of samples) {
    min = Math.min(min, sample);
    max = Math.max(max, sample);
  }
  return { first, min, max, last, delta: last - first };
}

function formatNumber(value: number): string {
  return value.toFixed(2);
}

function formatMb(bytes: number): string {
  return (bytes / MB).toFixed(1);
}

function passLabel(pass: boolean): string {
  return pass ? 'PASS' : 'FAIL';
}

export function buildReport(input: ReportInput): BenchReport {
  const { stats, durationMs } = input;
  const appendPercentiles = percentilesOf(stats.latenciesMs);
  const overshootPercentiles = percentilesOf(stats.overshootMs);
  const loop = stats.eventLoopDelay;
  const rss = rssSummary(stats.rssBytes);
  const seconds = durationMs / 1000;
  const fidelity =
    stats.eventsSent === stats.eventsReturned && stats.eventsReturned === input.rowsWritten;
  const targets: TargetCheck[] = [
    {
      name: 'append p95',
      target: '< 20 ms',
      actual: appendPercentiles.p95,
      pass: appendPercentiles.p95 < 20,
    },
    {
      name: 'event loop delay p99',
      target: '< 50 ms',
      actual: loop.p99,
      pass: loop.p99 < 50,
    },
    {
      name: 'rejected appends',
      target: '= 0',
      actual: stats.rejected,
      pass: stats.rejected === 0,
    },
    { name: 'rss delta', target: '< 100 MB', actual: rss.delta, pass: rss.delta < RSS_DELTA_LIMIT },
    {
      name: 'events sent == returned == rows',
      target: 'sent == returned == rowsWritten',
      actual: `sent=${stats.eventsSent} returned=${stats.eventsReturned} rows=${input.rowsWritten}`,
      pass: fidelity,
    },
    {
      name: 'integrity check',
      target: 'ok',
      actual: input.integrityCheck,
      pass: input.integrityCheck === 'ok',
    },
  ];
  return {
    params: input.params,
    durationMs,
    appendLatencyMs: { ...appendPercentiles, count: stats.latenciesMs.length },
    eventLoopDelayMs: { ...loop },
    timerOvershootMs: { ...overshootPercentiles, samples: stats.overshootMs.length },
    rejections: { total: stats.rejected, byCode: Object.fromEntries(stats.rejections) },
    rssBytes: rss,
    throughput: {
      appends: stats.appends,
      eventsSent: stats.eventsSent,
      eventsReturned: stats.eventsReturned,
      appendsPerSecond: seconds > 0 ? stats.appends / seconds : 0,
      eventsSentPerSecond: seconds > 0 ? stats.eventsSent / seconds : 0,
      eventsReturnedPerSecond: seconds > 0 ? stats.eventsReturned / seconds : 0,
    },
    storage: { rowsWritten: input.rowsWritten, integrityCheck: input.integrityCheck },
    targets,
    pass: targets.every((target) => target.pass),
  };
}

export function renderTable(report: BenchReport): string {
  const latency = report.appendLatencyMs;
  const loop = report.eventLoopDelayMs;
  const overshoot = report.timerOvershootMs;
  const rss = report.rssBytes;
  const targets = new Map(report.targets.map((target) => [target.name, target]));
  const result = (name: string): string => {
    const target = targets.get(name);
    return target === undefined ? '' : passLabel(target.pass);
  };
  const rows: string[][] = [
    ['metric', 'value', 'target', 'result'],
    ['append p50 (ms)', formatNumber(latency.p50), '', ''],
    ['append p95 (ms)', formatNumber(latency.p95), '< 20', result('append p95')],
    ['append p99 (ms)', formatNumber(latency.p99), '', ''],
    ['append max (ms)', formatNumber(latency.max), '', ''],
    ['event loop delay p50 (ms)', formatNumber(loop.p50), '', ''],
    ['event loop delay p95 (ms)', formatNumber(loop.p95), '', ''],
    ['event loop delay p99 (ms)', formatNumber(loop.p99), '< 50', result('event loop delay p99')],
    ['event loop delay max (ms)', formatNumber(loop.max), '', ''],
    ['timer overshoot p50 (ms)', formatNumber(overshoot.p50), '', ''],
    ['timer overshoot p95 (ms)', formatNumber(overshoot.p95), '', ''],
    ['timer overshoot p99 (ms)', formatNumber(overshoot.p99), '', ''],
    ['timer overshoot max (ms)', formatNumber(overshoot.max), '', ''],
    ['rejected appends', String(report.rejections.total), '= 0', result('rejected appends')],
    ['rss first (MB)', formatMb(rss.first), '', ''],
    ['rss min (MB)', formatMb(rss.min), '', ''],
    ['rss max (MB)', formatMb(rss.max), '', ''],
    ['rss last (MB)', formatMb(rss.last), '', ''],
    ['rss delta (MB)', formatMb(rss.delta), '< 100', result('rss delta')],
    ['events sent', String(report.throughput.eventsSent), '', ''],
    ['events returned', String(report.throughput.eventsReturned), '', ''],
    ['events sent/s', formatNumber(report.throughput.eventsSentPerSecond), '', ''],
    ['events returned/s', formatNumber(report.throughput.eventsReturnedPerSecond), '', ''],
    ['appends/s', formatNumber(report.throughput.appendsPerSecond), '', ''],
    ['rows written', String(report.storage.rowsWritten), '', ''],
    [
      'event fidelity',
      `sent ${report.throughput.eventsSent} / returned ${report.throughput.eventsReturned} / rows ${report.storage.rowsWritten}`,
      'all equal',
      result('events sent == returned == rows'),
    ],
    ['integrity check', report.storage.integrityCheck, 'ok', result('integrity check')],
  ];
  const widths = [0, 0, 0, 0];
  for (const row of rows) {
    row.forEach((cell, index) => {
      widths[index] = Math.max(widths[index] ?? 0, cell.length);
    });
  }
  const lines = rows.map((row) =>
    row.map((cell, index) => cell.padEnd(widths[index] ?? 0)).join('  '),
  );
  const divider = widths.map((width) => '-'.repeat(width)).join('  ');
  return [lines[0] ?? '', divider, ...lines.slice(1)].join('\n');
}

export function failureLines(report: BenchReport): string[] {
  return report.targets
    .filter((target) => !target.pass)
    .map((target) => `target failed: ${target.name} actual=${target.actual} target=${target.target}`);
}
