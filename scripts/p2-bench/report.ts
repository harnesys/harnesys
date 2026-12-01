import {
  type Percentiles,
  percentilesOf,
  RSS_DELTA_LIMIT,
  type TargetCheck,
} from '../p0-bench-report.ts';
import {
  APPEND_P95_LIMIT_MS,
  LOOP_P99_LIMIT_MS,
  READ_NAMES,
  READ_OVERHEAD_LIMIT_PERCENT,
} from './config.ts';
import type {
  BenchStats,
  LatencySummary,
  P2BenchReport,
  P2Params,
  ReadReport,
} from './types.ts';

function summarize(values: number[]): LatencySummary {
  return { ...percentilesOf(values), count: values.length };
}

function rssSummary(samples: number[]): P2BenchReport['rssBytes'] {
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

export function buildReport(input: {
  params: P2Params;
  stats: BenchStats;
  durationMs: number;
  rowsWritten: number;
  integrityCheck: string;
}): P2BenchReport {
  const { stats, durationMs } = input;
  const byQuery = {} as ReadReport['byQuery'];
  const allKysely: number[] = [];
  const allRaw: number[] = [];
  for (const name of READ_NAMES) {
    const samples = stats.read[name];
    byQuery[name] = { kysely: summarize(samples.kyselyMs), raw: summarize(samples.rawMs) };
    allKysely.push(...samples.kyselyMs);
    allRaw.push(...samples.rawMs);
  }
  const all = { kysely: summarize(allKysely), raw: summarize(allRaw) };
  const overheadPercent =
    all.raw.p95 > 0 ? ((all.kysely.p95 - all.raw.p95) / all.raw.p95) * 100 : 0;
  const rss = rssSummary(stats.rssBytes);
  const appends = summarize(stats.appendLatenciesMs);
  const fidelity =
    stats.eventsSent === stats.eventsReturned && stats.eventsReturned === input.rowsWritten;
  const seconds = durationMs / 1000;
  const targets: TargetCheck[] = [
    {
      name: 'append p95',
      target: `< ${APPEND_P95_LIMIT_MS} ms`,
      actual: appends.p95,
      pass: appends.p95 < APPEND_P95_LIMIT_MS,
    },
    {
      name: 'event loop delay p99',
      target: `< ${LOOP_P99_LIMIT_MS} ms`,
      actual: stats.eventLoopDelay.p99,
      pass: stats.eventLoopDelay.p99 < LOOP_P99_LIMIT_MS,
    },
    {
      name: 'rejected appends',
      target: '= 0',
      actual: stats.rejected,
      pass: stats.rejected === 0,
    },
    {
      name: 'rss delta',
      target: '< 100 MB',
      actual: rss.delta,
      pass: rss.delta < RSS_DELTA_LIMIT,
    },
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
    appends,
    reads: {
      all,
      byQuery,
      overhead: {
        kyselyP95Ms: all.kysely.p95,
        rawP95Ms: all.raw.p95,
        overheadPercent,
        limitPercent: READ_OVERHEAD_LIMIT_PERCENT,
        flagged: overheadPercent > READ_OVERHEAD_LIMIT_PERCENT,
      },
    },
    loop: {
      eventDelay: { ...stats.eventLoopDelay },
      readOvershoot: summarize(stats.loopOvershootMs),
    },
    rejections: { total: stats.rejected, byCode: Object.fromEntries(stats.rejections) },
    rssBytes: rss,
    throughput: {
      appends: stats.appends,
      eventsSent: stats.eventsSent,
      eventsReturned: stats.eventsReturned,
      appendsPerSecond: seconds > 0 ? stats.appends / seconds : 0,
      eventsSentPerSecond: seconds > 0 ? stats.eventsSent / seconds : 0,
    },
    storage: { rowsWritten: input.rowsWritten, integrityCheck: input.integrityCheck },
    targets,
    pass: targets.every((target) => target.pass),
  };
}

function formatNumber(value: number): string {
  return value.toFixed(2);
}

function formatMs(value: number): string {
  return value.toFixed(3);
}

function formatMb(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1);
}

function renderGrid(rows: string[][]): string {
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

export function renderTable(report: P2BenchReport): string {
  const appends = report.appends;
  const reads = report.reads;
  const loop = report.loop.eventDelay;
  const rss = report.rssBytes;
  const targets = new Map(report.targets.map((target) => [target.name, target]));
  const result = (name: string): string => {
    const target = targets.get(name);
    if (target === undefined) {
      return '';
    }
    return target.pass ? 'PASS' : 'FAIL';
  };
  return renderGrid([
    ['metric', 'value', 'target', 'result'],
    ['append p50 (ms)', formatNumber(appends.p50), '', ''],
    [
      'append p95 (ms)',
      formatNumber(appends.p95),
      `< ${APPEND_P95_LIMIT_MS}`,
      result('append p95'),
    ],
    ['append p99 (ms)', formatNumber(appends.p99), '', ''],
    ['append max (ms)', formatNumber(appends.max), '', ''],
    ['read p50 kysely (ms)', formatMs(reads.all.kysely.p50), '', ''],
    ['read p95 kysely (ms)', formatMs(reads.all.kysely.p95), '', ''],
    ['read p99 kysely (ms)', formatMs(reads.all.kysely.p99), '', ''],
    ['read p95 raw (ms)', formatMs(reads.all.raw.p95), '', ''],
    [
      'kysely/raw read p95 overhead (%)',
      formatNumber(reads.overhead.overheadPercent),
      `<= ${READ_OVERHEAD_LIMIT_PERCENT} (flag)`,
      reads.overhead.flagged ? 'FLAG' : 'ok',
    ],
    [
      'loop delay p99 (ms)',
      formatNumber(loop.p99),
      `< ${LOOP_P99_LIMIT_MS}`,
      result('event loop delay p99'),
    ],
    [
      'read loop overshoot p99 (ms)',
      formatNumber(report.loop.readOvershoot.p99),
      '',
      '',
    ],
    ['rejected appends', String(report.rejections.total), '= 0', result('rejected appends')],
    ['rss delta (MB)', formatMb(rss.delta), '< 100', result('rss delta')],
    [
      'event fidelity',
      `sent ${report.throughput.eventsSent} / returned ${report.throughput.eventsReturned} / rows ${report.storage.rowsWritten}`,
      'all equal',
      result('events sent == returned == rows'),
    ],
    ['integrity check', report.storage.integrityCheck, 'ok', result('integrity check')],
  ]);
}

export function renderReadTable(report: P2BenchReport): string {
  const rows: string[][] = [['query', 'kysely p50', 'kysely p95', 'kysely p99', 'raw p95']];
  for (const name of READ_NAMES) {
    const samples = report.reads.byQuery[name];
    rows.push([
      name,
      formatMs(samples.kysely.p50),
      formatMs(samples.kysely.p95),
      formatMs(samples.kysely.p99),
      formatMs(samples.raw.p95),
    ]);
  }
  return renderGrid(rows);
}

export function failureLines(report: P2BenchReport): string[] {
  const failures = report.targets
    .filter((target) => !target.pass)
    .map((target) => `target failed: ${target.name} actual=${target.actual} target=${target.target}`);
  if (report.reads.overhead.flagged) {
    failures.push(
      `read overhead flagged: kysely p95=${formatMs(report.reads.overhead.kyselyP95Ms)} ms raw p95=${formatMs(report.reads.overhead.rawP95Ms)} ms (+${formatNumber(report.reads.overhead.overheadPercent)}%) limit=${READ_OVERHEAD_LIMIT_PERCENT}%`,
    );
  }
  return failures;
}
