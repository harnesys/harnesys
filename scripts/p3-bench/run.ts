import { writeFileSync } from 'node:fs';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { Logger } from '../../packages/brix/src/index.ts';
import { EventClaimAdapter } from '../../apps/server/src/app/infra/org-sqlite/event-claim.adapter.ts';
import { PostgresPersistenceProvider } from '../../apps/server/src/app/infra/persistence/postgres/postgres-persistence-provider.ts';
import { OrgTransactionStore } from '../../apps/server/src/app/infra/persistence/transaction/org-transaction.store.ts';
import { SqliteRunEventStore } from '../../apps/server/src/app/infra/runtime/sqlite-run-events.adapter.ts';
import { SqliteRunLifecycleStore } from '../../apps/server/src/app/infra/runtime/sqlite-run-lifecycle.adapter.ts';
import { parseArgs } from '../p2-bench/cli.ts';
import type { AgentContext } from '../p2-bench/types.ts';
import { mulberry32 } from '../p2-bench/load.ts';
import {
  AGENT_SEED_STRIDE,
  BATCH,
  JITTER_SEED,
  ORG_ID,
  PATH_INTERVAL_MS,
  POSTGRES_POOL_MAX,
  PROFILE,
  READ_INTERVAL_MS,
  RSS_INTERVAL_MS,
  POOL_INTERVAL_MS,
  ADMIN_APPLICATION_NAME,
  RAW_APPLICATION_NAME,
} from './config.ts';
import {
  benchConfig,
  createDisposableDatabase,
  databaseLabel,
  disposableDatabaseName,
  dropDisposableDatabase,
  openClient,
  type PgClient,
  requireDatabaseUrl,
  withDatabaseName,
} from './database.ts';
import { collectIntegrity } from './integrity.ts';
import { runAgent, runReadLoop, samplePool } from './load.ts';
import { runProbe } from './probe.ts';
import { LIFECYCLE_READS, PATH_READS, emptyReadLatencyMap } from './reads.ts';
import { buildReport, failureLines, renderReadTable, renderTable } from './report.ts';
import { runIdOf, seedDatabase } from './seed.ts';
import type { BenchStats, IntegritySummary, P3BenchReport, ProbeSummary, ReadContext } from './types.ts';

class BenchLogger extends Logger {
  child(): Logger {
    return this;
  }

  info(): void {}

  debug(): void {}

  warn(): void {}

  error(): void {}
}

function emptyStats(): BenchStats {
  return {
    appendLatenciesMs: [],
    inFlightAppends: 0,
    peakAppendsInFlight: 0,
    read: emptyReadLatencyMap(),
    loopOvershootMs: [],
    pathOvershootMs: [],
    eventLoopDelay: { p50: 0, p95: 0, p99: 0, max: 0, samples: 0 },
    rssBytes: [],
    poolSamples: [],
    poolErrors: [],
    rejections: new Map(),
    rejected: 0,
    appends: 0,
    eventsSent: 0,
    eventsReturned: 0,
  };
}

interface CleanupState {
  dropped: boolean;
  errors: string[];
}

async function cleanup(input: {
  events: SqliteRunEventStore | undefined;
  provider: PostgresPersistenceProvider;
  raw: PgClient | undefined;
  admin: PgClient | undefined;
  loopHistogram: ReturnType<typeof monitorEventLoopDelay> | undefined;
  baseUrl: string;
  name: string;
}): Promise<CleanupState> {
  const errors: string[] = [];
  input.loopHistogram?.disable();
  try {
    await input.events?.close();
  } catch (error) {
    errors.push(`store close: ${error instanceof Error ? error.message : String(error)}`);
  }
  try {
    await input.provider.onModuleDestroy();
  } catch (error) {
    errors.push(`provider close: ${error instanceof Error ? error.message : String(error)}`);
  }
  try {
    await input.raw?.end();
  } catch (error) {
    errors.push(`raw client close: ${error instanceof Error ? error.message : String(error)}`);
  }
  try {
    await input.admin?.end();
  } catch (error) {
    errors.push(`admin client close: ${error instanceof Error ? error.message : String(error)}`);
  }
  let dropped = false;
  try {
    await dropDisposableDatabase(input.baseUrl, input.name);
    dropped = true;
  } catch (error) {
    errors.push(`database drop: ${error instanceof Error ? error.message : String(error)}`);
  }
  return { dropped, errors };
}

export async function main(): Promise<number> {
  const options = parseArgs(Bun.argv.slice(2));
  const baseUrl = requireDatabaseUrl();
  const name = disposableDatabaseName(options.agents);
  const url = withDatabaseName(baseUrl, name);
  await createDisposableDatabase(baseUrl, name);
  const provider = new PostgresPersistenceProvider(benchConfig(url));
  let admin: PgClient | undefined;
  let raw: PgClient | undefined;
  let events: SqliteRunEventStore | undefined;
  let rssTimer: ReturnType<typeof setInterval> | undefined;
  let poolTimer: ReturnType<typeof setInterval> | undefined;
  let loopHistogram: ReturnType<typeof monitorEventLoopDelay> | undefined;
  let stats: BenchStats | undefined;
  let integrity: IntegritySummary | undefined;
  let probe: ProbeSummary | undefined;
  let durationMs = 0;
  let cleanupState: CleanupState = { dropped: false, errors: [] };
  try {
    const session = await provider.openOrg(ORG_ID);
    const targets = await seedDatabase(session, options.agents, Date.now());
    const adminClient = await openClient(url, ADMIN_APPLICATION_NAME);
    admin = adminClient;
    const rawClient = await openClient(url, RAW_APPLICATION_NAME);
    raw = rawClient;
    const transactions = new OrgTransactionStore(provider, new BenchLogger());
    const activeEvents = new SqliteRunEventStore({ session, orgId: ORG_ID, transactions });
    events = activeEvents;
    const lifecycle = new SqliteRunLifecycleStore({
      session,
      orgId: ORG_ID,
      transactions,
      appendWithinTx: (executor, runId, threadId, pending) =>
        activeEvents.appendWithinTx(executor, runId, threadId, pending),
    });
    const claims = new EventClaimAdapter(provider);
    const context: ReadContext = { orgId: ORG_ID, lifecycle, claims, persistence: provider, targets };
    const benchStats = emptyStats();
    stats = benchStats;
    const contexts: AgentContext[] = [];
    for (let index = 0; index < options.agents; index += 1) {
      contexts.push({
        index,
        runId: runIdOf(index),
        epoch: 1,
        rng: mulberry32(JITTER_SEED + index * AGENT_SEED_STRIDE),
      });
    }
    const poolSamples: Promise<void>[] = [];
    const sample = async (): Promise<void> => {
      try {
        benchStats.poolSamples.push(await samplePool(adminClient));
      } catch (error) {
        benchStats.poolErrors.push(error instanceof Error ? error.message : String(error));
      }
    };
    await sample();
    benchStats.rssBytes.push(process.memoryUsage().rss);
    rssTimer = setInterval(() => {
      benchStats.rssBytes.push(process.memoryUsage().rss);
    }, RSS_INTERVAL_MS);
    poolTimer = setInterval(() => {
      poolSamples.push(sample());
    }, POOL_INTERVAL_MS);
    loopHistogram = monitorEventLoopDelay({ resolution: 10 });
    loopHistogram.enable();
    const startedAt = performance.now();
    const deadline = Date.now() + options.minutes * 60_000;
    await Promise.all([
      ...contexts.map((agent) => runAgent(agent, activeEvents, deadline, benchStats)),
      runReadLoop({
        definitions: LIFECYCLE_READS,
        context,
        raw: rawClient,
        deadline,
        intervalMs: READ_INTERVAL_MS,
        overshoot: benchStats.loopOvershootMs,
        stats: benchStats,
      }),
      runReadLoop({
        definitions: PATH_READS,
        context,
        raw: rawClient,
        deadline,
        intervalMs: PATH_INTERVAL_MS,
        overshoot: benchStats.pathOvershootMs,
        stats: benchStats,
      }),
    ]);
    durationMs = performance.now() - startedAt;
    loopHistogram.disable();
    benchStats.eventLoopDelay = {
      p50: loopHistogram.percentile(50) / 1e6,
      p95: loopHistogram.percentile(95) / 1e6,
      p99: loopHistogram.percentile(99) / 1e6,
      max: loopHistogram.max / 1e6,
      samples: loopHistogram.count,
    };
    benchStats.rssBytes.push(process.memoryUsage().rss);
    if (rssTimer !== undefined) {
      clearInterval(rssTimer);
      rssTimer = undefined;
    }
    if (poolTimer !== undefined) {
      clearInterval(poolTimer);
      poolTimer = undefined;
    }
    await Promise.allSettled(poolSamples);
    await sample();
    await activeEvents.close();
    events = undefined;
    probe = await runProbe({ persistence: provider, transactions, claims, agents: options.agents });
    integrity = await collectIntegrity(
      admin,
      ORG_ID,
      contexts.map((agent) => agent.runId),
    );
  } finally {
    if (rssTimer !== undefined) {
      clearInterval(rssTimer);
    }
    if (poolTimer !== undefined) {
      clearInterval(poolTimer);
    }
    cleanupState = await cleanup({ events, provider, raw, admin, loopHistogram, baseUrl, name });
  }
  if (stats === undefined || integrity === undefined || probe === undefined) {
    throw new Error('p3-bench did not collect a complete result');
  }
  const report: P3BenchReport = buildReport({
    params: {
      minutes: options.minutes,
      agents: options.agents,
      batch: BATCH,
      readIntervalMs: READ_INTERVAL_MS,
      pathIntervalMs: PATH_INTERVAL_MS,
      seed: JITTER_SEED,
      orgId: ORG_ID,
      database: databaseLabel(url),
      profile: PROFILE,
      poolMax: POSTGRES_POOL_MAX,
    },
    stats,
    durationMs,
    integrity,
    probe,
    databaseDropped: cleanupState.dropped,
  });
  process.stdout.write(
    `p3 postgres bench | agents=${options.agents} minutes=${options.minutes} batch=${BATCH} readInterval=${READ_INTERVAL_MS}ms pathInterval=${PATH_INTERVAL_MS}ms seed=${JITTER_SEED}\n`,
  );
  process.stdout.write(
    `profile=${PROFILE} (real Kysely stores through PostgresPersistenceProvider, pool max ${POSTGRES_POOL_MAX}; raw baseline on one dedicated pg client)\n`,
  );
  process.stdout.write(`${renderTable(report)}\n\n${renderReadTable(report)}\n\n${JSON.stringify(report, null, 2)}\n`);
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
  for (const error of cleanupState.errors) {
    process.stderr.write(`cleanup error: ${error}\n`);
  }
  return report.pass && cleanupState.errors.length === 0 ? 0 : 1;
}
