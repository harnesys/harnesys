import type { SessionEvent } from '../../packages/harnesys/src/ports/session-events.ts';
import type { AgentContext } from '../p2-bench/types.ts';
import { buildBatch } from '../p2-bench/load.ts';
import { ADMIN_APPLICATION_NAME, JITTER_MS, RAW_APPLICATION_NAME, TICK_BASE_MS } from './config.ts';
import type { PgClient } from './database.ts';
import type { BenchStats, PoolSample, ReadContext, ReadDefinition } from './types.ts';

export interface AppendStore {
  append(runId: string, expectedEpoch: number, events: SessionEvent[]): Promise<SessionEvent[]>;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function errorCodeOf(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = error.code;
    if (typeof code === 'string') {
      return code;
    }
  }
  return 'UNKNOWN';
}

async function appendBatch(
  store: AppendStore,
  context: AgentContext,
  events: SessionEvent[],
  stats: BenchStats,
): Promise<void> {
  const startedAt = performance.now();
  stats.inFlightAppends += 1;
  stats.peakAppendsInFlight = Math.max(stats.peakAppendsInFlight, stats.inFlightAppends);
  try {
    stats.eventsSent += events.length;
    const stored = await store.append(context.runId, context.epoch, events);
    stats.appendLatenciesMs.push(performance.now() - startedAt);
    stats.appends += 1;
    stats.eventsReturned += stored.length;
  } catch (error) {
    stats.appendLatenciesMs.push(performance.now() - startedAt);
    const code = errorCodeOf(error);
    stats.rejections.set(code, (stats.rejections.get(code) ?? 0) + 1);
    stats.rejected += 1;
    if (stats.firstUnexpected === undefined) {
      stats.firstUnexpected = error;
    }
  } finally {
    stats.inFlightAppends -= 1;
  }
}

export async function runAgent(
  context: AgentContext,
  store: AppendStore,
  deadline: number,
  stats: BenchStats,
): Promise<void> {
  let tick = 0;
  while (Date.now() < deadline) {
    await appendBatch(store, context, buildBatch(context.index, tick), stats);
    tick += 1;
    await sleep(TICK_BASE_MS + (context.rng() * 2 - 1) * JITTER_MS);
  }
  await appendBatch(
    store,
    context,
    [{ type: 'run.completed', text: `run ${context.runId} finished` }],
    stats,
  );
}

interface ReadLoopInput {
  definitions: readonly ReadDefinition[];
  context: ReadContext;
  raw: PgClient;
  deadline: number;
  intervalMs: number;
  overshoot: number[];
  stats: BenchStats;
}

export async function runReadLoop(input: ReadLoopInput): Promise<void> {
  const { definitions, context, raw, deadline, intervalMs, overshoot, stats } = input;
  let iteration = 0;
  let last = performance.now();
  while (Date.now() < deadline) {
    const now = Date.now();
    const startIndex = iteration % definitions.length;
    for (let offset = 0; offset < definitions.length; offset += 1) {
      const definition = definitions[(startIndex + offset) % definitions.length];
      if (definition === undefined) {
        continue;
      }
      const params = definition.params(context.targets, now, context.orgId);
      if (iteration % 2 === 0) {
        const rawStarted = performance.now();
        await raw.query(definition.sql, params);
        const realStarted = performance.now();
        await definition.real(context, now);
        const finished = performance.now();
        stats.read[definition.name].rawMs.push(realStarted - rawStarted);
        stats.read[definition.name].realMs.push(finished - realStarted);
      } else {
        const realStarted = performance.now();
        await definition.real(context, now);
        const rawStarted = performance.now();
        await raw.query(definition.sql, params);
        const finished = performance.now();
        stats.read[definition.name].realMs.push(rawStarted - realStarted);
        stats.read[definition.name].rawMs.push(finished - rawStarted);
      }
    }
    const finished = performance.now();
    overshoot.push(Math.max(0, finished - last - intervalMs));
    last = finished;
    iteration += 1;
    await sleep(intervalMs);
  }
}

export async function samplePool(client: PgClient): Promise<PoolSample> {
  const result = await client.query<{
    total: number;
    active: number;
    idle: number;
    lock_wait: number;
  }>(
    `SELECT
       count(*)::int AS total,
       count(*) FILTER (WHERE state = 'active')::int AS active,
       count(*) FILTER (WHERE state = 'idle')::int AS idle,
       count(*) FILTER (WHERE wait_event_type = 'Lock')::int AS lock_wait
     FROM pg_stat_activity
     WHERE datname = current_database()
       AND application_name <> ALL($1::text[])`,
    [[ADMIN_APPLICATION_NAME, RAW_APPLICATION_NAME]],
  );
  const row = result.rows[0];
  return {
    total: row?.total ?? 0,
    active: row?.active ?? 0,
    idle: row?.idle ?? 0,
    lockWait: row?.lock_wait ?? 0,
  };
}
