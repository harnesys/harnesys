import type { SessionEvent } from '../../packages/harnesys/src/ports/session-events.ts';
import type { OrgSqliteHandle } from '../../apps/server/src/app/infra/org-sqlite/org-sqlite-session.ts';
import type { SqliteRunEventStore } from '../../apps/server/src/app/infra/runtime/sqlite-run-events.adapter.ts';
import type { SqliteRunLifecycleStore } from '../../apps/server/src/app/infra/runtime/sqlite-run-lifecycle.adapter.ts';
import { BATCH, JITTER_MS, READ_INTERVAL_MS, TICK_BASE_MS } from './config.ts';
import { READ_DEFINITIONS } from './reads.ts';
import type { AgentContext, BenchStats, ReadTargets } from './types.ts';

function toolEvent(index: number, tick: number, slot: number): SessionEvent {
  const completed = slot % 2 === 0;
  return {
    type: 'tool',
    phase: completed ? 'completed' : 'requested',
    toolCallId: `call-${index}-${tick}-${slot}`,
    name: completed ? 'read_file' : 'grep',
    input: { path: `src/module-${slot}.ts` },
    ...(completed ? { output: { lines: 12, ok: true } } : {}),
  };
}

function assistantEvent(index: number, tick: number, slot: number): SessionEvent {
  return {
    type: 'text-delta',
    id: `delta-${index}-${tick}-${slot}`,
    text: `agent ${index} tick ${tick} slot ${slot}`,
  };
}

function usageEvent(index: number, tick: number): SessionEvent {
  return {
    type: 'model.usage',
    usage: { model: 'p2-bench', promptTokens: 128, generatedTokens: 32, totalTokens: 160 },
    text: `agent ${index} tick ${tick} usage`,
    finishReason: 'stop',
  };
}

export function buildBatch(index: number, tick: number): SessionEvent[] {
  const events: SessionEvent[] = [];
  for (let slot = 0; slot < BATCH; slot += 1) {
    if (slot === 0 && tick > 0 && tick % 10 === 0) {
      events.push(usageEvent(index, tick));
    } else if (slot % 2 === 0) {
      events.push(toolEvent(index, tick, slot));
    } else {
      events.push(assistantEvent(index, tick, slot));
    }
  }
  return events;
}

export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function sleep(ms: number): Promise<void> {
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
  store: SqliteRunEventStore,
  context: AgentContext,
  events: SessionEvent[],
  stats: BenchStats,
): Promise<void> {
  const startedAt = performance.now();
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
    if (code !== 'SQLITE_BUSY' && stats.firstUnexpected === undefined) {
      stats.firstUnexpected = error;
    }
  }
}

export async function runAgent(
  context: AgentContext,
  store: SqliteRunEventStore,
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

export async function runReadLoop(
  handle: OrgSqliteHandle,
  store: SqliteRunLifecycleStore,
  targets: ReadTargets,
  deadline: number,
  stats: BenchStats,
): Promise<void> {
  const statements = READ_DEFINITIONS.map((definition) => handle.reader.prepare(definition.sql));
  let iteration = 0;
  let last = performance.now();
  try {
    while (Date.now() < deadline) {
      const now = Date.now();
      const startIndex = iteration % READ_DEFINITIONS.length;
      for (let offset = 0; offset < READ_DEFINITIONS.length; offset += 1) {
        const index = (startIndex + offset) % READ_DEFINITIONS.length;
        const definition = READ_DEFINITIONS[index];
        const statement = statements[index];
        if (definition === undefined || statement === undefined) {
          continue;
        }
        const params = definition.params(targets, now);
        if (iteration % 2 === 0) {
          const rawStarted = performance.now();
          statement.all(...params);
          const kyselyStarted = performance.now();
          await definition.kysely(store, targets, now);
          const finished = performance.now();
          stats.read[definition.name].rawMs.push(kyselyStarted - rawStarted);
          stats.read[definition.name].kyselyMs.push(finished - kyselyStarted);
        } else {
          const kyselyStarted = performance.now();
          await definition.kysely(store, targets, now);
          const rawStarted = performance.now();
          statement.all(...params);
          const finished = performance.now();
          stats.read[definition.name].kyselyMs.push(rawStarted - kyselyStarted);
          stats.read[definition.name].rawMs.push(finished - rawStarted);
        }
      }
      const finished = performance.now();
      stats.loopOvershootMs.push(Math.max(0, finished - last - READ_INTERVAL_MS));
      last = finished;
      iteration += 1;
      await sleep(READ_INTERVAL_MS);
    }
  } finally {
    for (const statement of statements) {
      statement.finalize();
    }
  }
}
