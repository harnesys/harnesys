import { percentilesOf, RSS_DELTA_LIMIT, type TargetCheck } from '../p0-bench-report.ts';
import {
  LOOP_P99_LIMIT_MS,
  P25_READ_P95_BASELINE_MS,
  READ_OVERHEAD_LIMIT_PERCENT,
  appendP95LimitMs,
} from './config.ts';
import { READ_DEFINITIONS } from './reads.ts';
import type {
  BenchStats,
  IntegritySummary,
  LatencySummary,
  P3BenchReport,
  P3Params,
  PoolSummary,
  ProbeSummary,
  ReadGroup,
  ReadReport,
} from './types.ts';

function summarize(values: number[]): LatencySummary {
  return { ...percentilesOf(values), count: values.length };
}

function rssSummary(samples: number[]): P3BenchReport['rssBytes'] {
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

function buildReadReport(stats: BenchStats, groups: readonly ReadGroup[]): ReadReport {
  const byQuery: ReadReport['byQuery'] = {};
  const allReal: number[] = [];
  const allRaw: number[] = [];
  for (const definition of READ_DEFINITIONS) {
    if (!groups.includes(definition.group)) {
      continue;
    }
    const samples = stats.read[definition.name];
    byQuery[definition.name] = {
      real: summarize(samples.realMs),
      raw: summarize(samples.rawMs),
    };
    allReal.push(...samples.realMs);
    allRaw.push(...samples.rawMs);
  }
  const all = { real: summarize(allReal), raw: summarize(allRaw) };
  const overheadPercent =
    all.raw.p95 > 0 ? ((all.real.p95 - all.raw.p95) / all.raw.p95) * 100 : 0;
  return {
    all,
    byQuery,
    overhead: {
      realP95Ms: all.real.p95,
      rawP95Ms: all.raw.p95,
      overheadPercent,
      limitPercent: READ_OVERHEAD_LIMIT_PERCENT,
      flagged: overheadPercent > READ_OVERHEAD_LIMIT_PERCENT,
    },
  };
}

function poolSummary(stats: BenchStats, max: number): PoolSummary {
  let totalMax = 0;
  let activeMax = 0;
  let idleMax = 0;
  let lockWaitMax = 0;
  for (const sample of stats.poolSamples) {
    totalMax = Math.max(totalMax, sample.total);
    activeMax = Math.max(activeMax, sample.active);
    idleMax = Math.max(idleMax, sample.idle);
    lockWaitMax = Math.max(lockWaitMax, sample.lockWait);
  }
  return {
    max,
    samples: stats.poolSamples.length,
    errors: stats.poolErrors.length,
    totalMax,
    activeMax,
    idleMax,
    lockWaitMax,
  };
}

interface BuildInput {
  params: P3Params;
  stats: BenchStats;
  durationMs: number;
  integrity: IntegritySummary;
  probe: ProbeSummary;
  databaseDropped: boolean;
}

export function buildReport(input: BuildInput): P3BenchReport {
  const { params, stats, integrity, probe } = input;
  const appends = summarize(stats.appendLatenciesMs);
  const lifecycle = buildReadReport(stats, ['lifecycle']);
  const path = buildReadReport(stats, ['path']);
  const rss = rssSummary(stats.rssBytes);
  const fidelityPass =
    stats.eventsSent === stats.eventsReturned &&
    stats.eventsReturned === integrity.counts.agentRunEvents;
  const seconds = input.durationMs / 1000;
  const appendLimit = appendP95LimitMs(params.agents);
  const targets: TargetCheck[] = [
    {
      name: 'append p95',
      target: `< ${appendLimit} ms`,
      actual: appends.p95,
      pass: appends.p95 < appendLimit,
    },
  ];
  if (params.agents === 10) {
    targets.push({
      name: 'event loop delay p99',
      target: `< ${LOOP_P99_LIMIT_MS} ms`,
      actual: stats.eventLoopDelay.p99,
      pass: stats.eventLoopDelay.p99 < LOOP_P99_LIMIT_MS,
    });
  }
  targets.push(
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
      name: 'event fidelity',
      target: 'sent == returned == agent rows',
      actual: `sent=${stats.eventsSent} returned=${stats.eventsReturned} rows=${integrity.counts.agentRunEvents}`,
      pass: fidelityPass,
    },
    {
      name: 'db integrity',
      target: 'seq gaps, counters, fks, duplicates = 0',
      actual: `seqGaps=${integrity.seqGaps} runCounters=${integrity.runCounterMismatches} threadCounters=${integrity.threadCounterMismatches} fks=${integrity.fkViolations} duplicateSeqs=${integrity.duplicateSeqs}`,
      pass: integrity.pass,
    },
    {
      name: 'claim probe',
      target: 'one owner, loser renew rejected, winner marked done',
      actual: `runs=${probe.claims.runs} owners=${probe.claims.owners} renewLosers=${probe.claims.renewLosers} markDone=${probe.claims.markDoneWinners}`,
      pass:
        probe.claims.runs === params.agents &&
        probe.claims.owners === params.agents &&
        probe.claims.renewWinners === params.agents &&
        probe.claims.renewLosers === params.agents &&
        probe.claims.markDoneWinners === params.agents &&
        probe.claims.failures === 0,
    },
    {
      name: 'queue probe',
      target: 'one duplicate per pair, one thread event per pair',
      actual: `plainPairs=${probe.queue.plainPairs} plainDuplicates=${probe.queue.plainDuplicates} threadEvents=${probe.queue.threadEvents} failures=${probe.queue.failures}`,
      pass:
        probe.queue.plainPairs === params.agents &&
        probe.queue.plainDuplicates === params.agents &&
        probe.queue.plainRows === params.agents &&
        probe.queue.threadPairs === params.agents &&
        probe.queue.threadDuplicates === params.agents &&
        probe.queue.threadEvents === params.agents &&
        probe.queue.threadSeqAdvanced === params.agents &&
        probe.queue.failures === 0,
    },
    {
      name: 'migrations applied',
      target: 'org, identity, machine ledgers non-empty',
      actual: integrity.migrations.map((item) => `${item.ledger}=${item.applied}`).join(' '),
      pass: integrity.migrations.every((item) => item.applied > 0),
    },
    {
      name: 'database dropped',
      target: 'disposable database removed',
      actual: input.databaseDropped ? 'dropped' : 'left behind',
      pass: input.databaseDropped,
    },
  );
  return {
    params,
    durationMs: input.durationMs,
    appends,
    peakAppendsInFlight: stats.peakAppendsInFlight,
    reads: { lifecycle, path, all: buildReadReport(stats, ['lifecycle', 'path']) },
    loop: {
      eventDelay: {
        ...stats.eventLoopDelay,
        count: stats.eventLoopDelay.samples,
        samples: stats.eventLoopDelay.samples,
      },
      readOvershoot: summarize(stats.loopOvershootMs),
      pathOvershoot: summarize(stats.pathOvershootMs),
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
    fidelity: {
      sent: stats.eventsSent,
      returned: stats.eventsReturned,
      rows: integrity.counts.agentRunEvents,
      pass: fidelityPass,
    },
    integrity,
    pool: poolSummary(stats, params.poolMax),
    probe,
    databaseDropped: input.databaseDropped,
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

export function renderGrid(rows: string[][]): string {
  const columns = rows.reduce((max, row) => Math.max(max, row.length), 0);
  const widths = Array.from({ length: columns }, () => 0);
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

function resultOf(targets: readonly TargetCheck[], name: string): string {
  const target = targets.find((item) => item.name === name);
  if (target === undefined) {
    return '';
  }
  return target.pass ? 'PASS' : 'FAIL';
}

export function renderTable(report: P3BenchReport): string {
  const appends = report.appends;
  const lifecycle = report.reads.lifecycle;
  const path = report.reads.path;
  const loop = report.loop.eventDelay;
  const rss = report.rssBytes;
  const pool = report.pool;
  const integrity = report.integrity;
  const probe = report.probe;
  const targets = report.targets;
  return renderGrid([
    ['metric', 'value', 'target', 'result'],
    ['append p50 (ms)', formatNumber(appends.p50), '', ''],
    ['append p95 (ms)', formatNumber(appends.p95), `< ${appendP95LimitMs(report.params.agents)}`, resultOf(targets, 'append p95')],
    ['append p99 (ms)', formatNumber(appends.p99), '', ''],
    ['append max (ms)', formatNumber(appends.max), '', ''],
    ['peak appends in flight', String(report.peakAppendsInFlight), '', ''],
    ['read lifecycle p50 real (ms)', formatMs(lifecycle.all.real.p50), '', ''],
    ['read lifecycle p95 real (ms)', formatMs(lifecycle.all.real.p95), `P2.5 baseline ${P25_READ_P95_BASELINE_MS}`, lifecycle.all.real.p95 > P25_READ_P95_BASELINE_MS * 1.2 ? 'FLAG' : 'ok'],
    ['read lifecycle p95 raw (ms)', formatMs(lifecycle.all.raw.p95), '', ''],
    ['read lifecycle p95 overhead (%)', formatNumber(lifecycle.overhead.overheadPercent), `<= ${READ_OVERHEAD_LIMIT_PERCENT} (flag)`, lifecycle.overhead.flagged ? 'FLAG' : 'ok'],
    ['read path p95 real (ms)', formatMs(path.all.real.p95), '', ''],
    ['read path p95 raw (ms)', formatMs(path.all.raw.p95), '', ''],
    ['read path p95 overhead (%)', formatNumber(path.overhead.overheadPercent), `<= ${READ_OVERHEAD_LIMIT_PERCENT} (flag)`, path.overhead.flagged ? 'FLAG' : 'ok'],
    ['loop delay p99 (ms)', formatNumber(loop.p99), report.params.agents === 10 ? `< ${LOOP_P99_LIMIT_MS}` : 'observed', resultOf(targets, 'event loop delay p99')],
    ['read loop overshoot p99 (ms)', formatNumber(report.loop.readOvershoot.p99), '', ''],
    ['path loop overshoot p99 (ms)', formatNumber(report.loop.pathOvershoot.p99), '', ''],
    ['rejected appends', String(report.rejections.total), '= 0', resultOf(targets, 'rejected appends')],
    ['rss delta (MB)', formatMb(rss.delta), '< 100', resultOf(targets, 'rss delta')],
    ['event fidelity', `sent ${report.fidelity.sent} / returned ${report.fidelity.returned} / rows ${report.fidelity.rows}`, 'all equal', resultOf(targets, 'event fidelity')],
    ['seq gaps / run counters / thread counters', `${integrity.seqGaps} / ${integrity.runCounterMismatches} / ${integrity.threadCounterMismatches}`, 'all 0', resultOf(targets, 'db integrity')],
    ['fk violations / duplicate seqs', `${integrity.fkViolations} / ${integrity.duplicateSeqs}`, 'all 0', resultOf(targets, 'db integrity')],
    ['counts threads/runs/events/claims/queue', `${integrity.counts.threads}/${integrity.counts.runs}/${integrity.counts.runEvents}/${integrity.counts.claims}/${integrity.counts.queue}`, '', ''],
    ['constraints / indexes', `${integrity.constraints} / ${integrity.indexes}`, '', ''],
    ['pool peak total/active/idle/lock', `${pool.totalMax}/${pool.activeMax}/${pool.idleMax}/${pool.lockWaitMax}`, `max ${pool.max}`, ''],
    ['migrations', integrity.migrations.map((item) => `${item.ledger}:${item.applied}:${item.latest}`).join(' '), 'all applied', resultOf(targets, 'migrations applied')],
    ['claim probe runs/owners/renew loser/markDone', `${probe.claims.runs}/${probe.claims.owners}/${probe.claims.renewLosers}/${probe.claims.markDoneWinners}`, 'one owner each', resultOf(targets, 'claim probe')],
    ['queue probe pairs/duplicates/thread events', `${probe.queue.plainPairs}/${probe.queue.plainDuplicates}/${probe.queue.threadEvents}`, 'one duplicate each', resultOf(targets, 'queue probe')],
    ['probe duration (ms)', formatNumber(probe.durationMs), '', ''],
    ['database dropped', report.databaseDropped ? 'yes' : 'no', 'yes', resultOf(targets, 'database dropped')],
  ]);
}

export function renderReadTable(report: P3BenchReport): string {
  const rows: string[][] = [['query', 'group', 'real p50', 'real p95', 'real p99', 'raw p95']];
  for (const definition of READ_DEFINITIONS) {
    const samples = report.reads[definition.group].byQuery[definition.name];
    if (samples === undefined) {
      continue;
    }
    rows.push([
      definition.name,
      definition.group,
      formatMs(samples.real.p50),
      formatMs(samples.real.p95),
      formatMs(samples.real.p99),
      formatMs(samples.raw.p95),
    ]);
  }
  return renderGrid(rows);
}

export function failureLines(report: P3BenchReport): string[] {
  const lines = report.targets
    .filter((target) => !target.pass)
    .map((target) => `target failed: ${target.name} actual=${target.actual} target=${target.target}`);
  if (report.reads.lifecycle.overhead.flagged) {
    lines.push(
      `read overhead flagged: lifecycle real p95=${formatMs(report.reads.lifecycle.overhead.realP95Ms)} ms raw p95=${formatMs(report.reads.lifecycle.overhead.rawP95Ms)} ms (+${formatNumber(report.reads.lifecycle.overhead.overheadPercent)}%)`,
    );
  }
  if (report.reads.path.overhead.flagged) {
    lines.push(
      `read overhead flagged: path real p95=${formatMs(report.reads.path.overhead.realP95Ms)} ms raw p95=${formatMs(report.reads.path.overhead.rawP95Ms)} ms (+${formatNumber(report.reads.path.overhead.overheadPercent)}%)`,
    );
  }
  for (const error of report.probe.errors) {
    lines.push(`probe error: ${error}`);
  }
  return lines;
}
