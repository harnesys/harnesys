import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { Logger } from '../../packages/brix/src/index.ts';
import type { AppConfig } from '../../apps/server/src/config.schema.ts';
import { HostFsLayoutAdapter } from '../../apps/server/src/app/infra/fs-layout/host-fs-layout.adapter.ts';
import {
  invalidateOrgSqliteCache,
  openOrgSqlite,
  type OrgSqliteHandle,
} from '../../apps/server/src/app/infra/org-sqlite/org-sqlite-session.ts';
import { SqlitePersistenceProvider } from '../../apps/server/src/app/infra/persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../../apps/server/src/app/infra/persistence/transaction/org-transaction.store.ts';
import { SqliteRunEventStore } from '../../apps/server/src/app/infra/runtime/sqlite-run-events.adapter.ts';
import { SqliteRunLifecycleStore } from '../../apps/server/src/app/infra/runtime/sqlite-run-lifecycle.adapter.ts';
import { parseArgs } from './cli.ts';
import {
  BATCH,
  JITTER_SEED,
  AGENT_SEED_STRIDE,
  ORG_ID,
  PROFILE,
  READ_INTERVAL_MS,
  RSS_INTERVAL_MS,
} from './config.ts';
import { mulberry32, runAgent, runReadLoop } from './load.ts';
import { emptyReadLatencyMap } from './reads.ts';
import { buildReport, failureLines, renderReadTable, renderTable } from './report.ts';
import { runIdOf, seedDatabase } from './seed.ts';
import type { AgentContext, BenchStats } from './types.ts';

class BenchLogger extends Logger {
  child(): Logger {
    return this;
  }

  info(): void {}

  debug(): void {}

  warn(): void {}

  error(): void {}
}

function benchConfig(home: string): AppConfig {
  const githubApp = {
    appId: '',
    privateKey: '',
    clientId: '',
    clientSecret: '',
    webhookSecret: '',
    appSlug: '',
  };
  return {
    environment: 'bench',
    server: { host: '127.0.0.1', port: 0, api: { prefix: 'api', version: undefined } },
    app: { name: 'p2-bench', version: '0.0.0' },
    harnesys: { home, masterKey: '', publicUrl: '' },
    githubApp,
  };
}

export async function main(): Promise<number> {
  const options = parseArgs(Bun.argv.slice(2));
  const home = mkdtempSync(join(tmpdir(), 'harnesys-p2-bench-'));
  const layout = new HostFsLayoutAdapter(benchConfig(home));
  let handle: OrgSqliteHandle | undefined;
  let store: SqliteRunEventStore | undefined;
  let rssTimer: ReturnType<typeof setInterval> | undefined;
  try {
    handle = openOrgSqlite(layout, ORG_ID);
    const activeHandle = handle;
    const seededAt = Date.now();
    const targets = seedDatabase(activeHandle, options.agents, seededAt);
    const transactions = new OrgTransactionStore(
      new SqlitePersistenceProvider(layout),
      new BenchLogger(),
    );
    const activeStore = new SqliteRunEventStore({
      session: activeHandle,
      orgId: ORG_ID,
      transactions,
    });
    const lifecycle = new SqliteRunLifecycleStore({
      session: activeHandle,
      orgId: ORG_ID,
      transactions,
      appendWithinTx: () => {
        throw new Error('p2-bench is read-only');
      },
    });
    store = activeStore;
    const stats: BenchStats = {
      appendLatenciesMs: [],
      read: emptyReadLatencyMap(),
      loopOvershootMs: [],
      eventLoopDelay: { p50: 0, p95: 0, p99: 0, max: 0, samples: 0 },
      rssBytes: [],
      rejections: new Map(),
      rejected: 0,
      appends: 0,
      eventsSent: 0,
      eventsReturned: 0,
    };
    const contexts: AgentContext[] = [];
    for (let index = 0; index < options.agents; index += 1) {
      const rng = mulberry32(JITTER_SEED + index * AGENT_SEED_STRIDE);
      contexts.push({ index, runId: runIdOf(index), epoch: 1, rng });
    }
    stats.rssBytes.push(process.memoryUsage().rss);
    rssTimer = setInterval(() => {
      stats.rssBytes.push(process.memoryUsage().rss);
    }, RSS_INTERVAL_MS);
    const loopHistogram = monitorEventLoopDelay({ resolution: 10 });
    loopHistogram.enable();
    const startedAt = performance.now();
    const deadline = Date.now() + options.minutes * 60_000;
    await Promise.all([
      ...contexts.map((context) => runAgent(context, activeStore, deadline, stats)),
      runReadLoop(activeHandle, lifecycle, targets, deadline, stats),
    ]);
    const durationMs = performance.now() - startedAt;
    loopHistogram.disable();
    stats.eventLoopDelay = {
      p50: loopHistogram.percentile(50) / 1e6,
      p95: loopHistogram.percentile(95) / 1e6,
      p99: loopHistogram.percentile(99) / 1e6,
      max: loopHistogram.max / 1e6,
      samples: loopHistogram.count,
    };
    stats.rssBytes.push(process.memoryUsage().rss);
    await activeStore.close();
    store = undefined;
    const count = activeHandle.sqlite
      .query('SELECT COUNT(*) AS count FROM run_events')
      .get() as { count: number } | null;
    const integrity = activeHandle.sqlite.query('PRAGMA integrity_check').all() as {
      integrity_check: string;
    }[];
    const report = buildReport({
      params: {
        minutes: options.minutes,
        agents: options.agents,
        batch: BATCH,
        readIntervalMs: READ_INTERVAL_MS,
        seed: JITTER_SEED,
        orgId: ORG_ID,
        databasePath: layout.orgDbPath(ORG_ID),
        profile: PROFILE,
      },
      stats,
      durationMs,
      rowsWritten: count?.count ?? 0,
      integrityCheck: integrity.map((row) => row.integrity_check).join('; ') || 'unknown',
    });
    process.stdout.write(
      `p2 read loop bench | agents=${options.agents} minutes=${options.minutes} readInterval=${READ_INTERVAL_MS}ms seed=${JITTER_SEED}\n`,
    );
    process.stdout.write(
      `profile=${PROFILE} (seven lifecycle reads through SqliteRunLifecycleStore over the WAL reader; raw prepared baseline on the same connection)\n`,
    );
    process.stdout.write(
      `${renderTable(report)}\n\n${renderReadTable(report)}\n\n${JSON.stringify(report, null, 2)}\n`,
    );
    if (options.out !== undefined) {
      writeFileSync(options.out, `${JSON.stringify(report, null, 2)}\n`);
    }
    if (stats.firstUnexpected !== undefined) {
      const error = stats.firstUnexpected;
      const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
      process.stderr.write(`unexpected append error: ${detail}\n`);
    }
    for (const line of failureLines(report)) {
      process.stderr.write(`${line}\n`);
    }
    return report.pass ? 0 : 1;
  } finally {
    if (rssTimer !== undefined) {
      clearInterval(rssTimer);
    }
    await store?.close();
    handle?.reader.close();
    handle?.sqlite.close();
    invalidateOrgSqliteCache(layout, ORG_ID);
    rmSync(home, { recursive: true, force: true });
  }
}
