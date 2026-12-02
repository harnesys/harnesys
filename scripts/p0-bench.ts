import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import type { SessionEvent } from '../packages/harnesys/src/ports/session-events.ts';
import type { AppConfig } from '../apps/server/src/config.schema.ts';
import { HostFsLayoutAdapter } from '../apps/server/src/app/infra/fs-layout/host-fs-layout.adapter.ts';
import {
  invalidateOrgSqliteCache, openOrgSqlite, type OrgSqliteHandle,
} from '../apps/server/src/app/infra/org-sqlite/org-sqlite-session.ts';
import { SqlitePersistenceProvider } from '../apps/server/src/app/infra/persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../apps/server/src/app/infra/persistence/transaction/org-transaction.store.ts';
import {
  type AgentInsert, agentsTable, type RunInsert, runsTable, type ThreadInsert, threadsTable,
} from '../apps/server/src/app/infra/org-sqlite/schema/index.ts';
import { SqliteRunEventStore } from '../apps/server/src/app/infra/runtime/sqlite-run-events.adapter.ts';
import { type BenchStats, buildReport, failureLines, renderTable } from './p0-bench-report.ts';

const ORG_ID = 'org-p0-bench';
const PROFILE = 'persistence-only';
const JITTER_SEED = 0x5eed;
const TICK_BASE_MS = 200;
const JITTER_MS = 40;
const LOOP_INTERVAL_MS = 10;
const RSS_INTERVAL_MS = 5_000;
const AGENT_SEED_STRIDE = 7919;

interface BenchOptions { minutes: number; agents: number; batch: number; out?: string }

interface AgentContext { index: number; runId: string; epoch: number; rng: () => number }

function positiveNumber(raw: string, name: string): number {
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`invalid ${name}: ${raw}`);
  }
  return value;
}

function positiveInteger(raw: string, name: string): number {
  const value = positiveNumber(raw, name);
  if (!Number.isInteger(value)) {
    throw new Error(`invalid ${name}: ${raw}`);
  }
  return value;
}

function parseArgs(argv: string[]): BenchOptions {
  const known = new Set(['minutes', 'agents', 'batch', 'out']);
  const values = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 2) {
    const token = argv[index] ?? '';
    if (!token.startsWith('--')) {
      throw new Error(`unexpected argument: ${token}`);
    }
    const key = token.slice(2);
    if (!known.has(key)) {
      throw new Error(`unknown flag: ${token}`);
    }
    const value = argv[index + 1];
    if (value === undefined) {
      throw new Error(`missing value for ${token}`);
    }
    values.set(key, value);
  }
  const minutes = positiveNumber(values.get('minutes') ?? '1', 'minutes');
  const agents = positiveInteger(values.get('agents') ?? '10', 'agents');
  const batch = positiveInteger(values.get('batch') ?? '8', 'batch');
  const out = values.get('out');
  return { minutes, agents, batch, ...(out === undefined ? {} : { out }) };
}

function benchConfig(home: string): AppConfig {
  const githubApp = {
    appId: '', privateKey: '', clientId: '', clientSecret: '', webhookSecret: '', appSlug: '',
  };
  return {
    environment: 'bench',
    server: { host: '127.0.0.1', port: 0, api: { prefix: 'api', version: undefined } },
    app: { name: 'p0-bench', version: '0.0.0' },
    harnesys: { home, masterKey: '', publicUrl: '' },
    githubApp,
  };
}

function agentIdOf(index: number): string { return `agent-${index}`; }

function threadIdOf(index: number): string { return `thread-${index}`; }

function runIdOf(index: number): string { return `run-${index}`; }

function seedDatabase(handle: OrgSqliteHandle, agents: number): void {
  const now = new Date().toISOString();
  const agentRows: AgentInsert[] = [];
  const threadRows: ThreadInsert[] = [];
  const runRows: RunInsert[] = [];
  for (let index = 0; index < agents; index += 1) {
    const id = agentIdOf(index);
    const name = `Bench Agent ${index}`;
    agentRows.push({
      id, orgId: ORG_ID, name, role: 'bench', instructions: 'bench', model: 'p0-bench',
      createdAt: now, updatedAt: now,
    });
    threadRows.push({
      id: threadIdOf(index), orgId: ORG_ID, title: `Bench Thread ${index}`,
      kind: 'chat', createdAt: now, updatedAt: now, lastReadAt: now,
    });
    runRows.push({
      runId: runIdOf(index), orgId: ORG_ID, threadId: threadIdOf(index), agentId: id,
      agentName: name, status: 'running', attempt: 1, leaseEpoch: 1, lastSeq: 0,
      createdAt: now, updatedAt: now,
    });
  }
  handle.db.insert(agentsTable).values(agentRows).run();
  handle.db.insert(threadsTable).values(threadRows).run();
  handle.db.insert(runsTable).values(runRows).run();
}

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
  const id = `delta-${index}-${tick}-${slot}`;
  return { type: 'text-delta', id, text: `agent ${index} tick ${tick} slot ${slot}` };
}

function usageEvent(index: number, tick: number): SessionEvent {
  return {
    type: 'model.usage',
    usage: { model: 'p0-bench', promptTokens: 128, generatedTokens: 32, totalTokens: 160 },
    text: `agent ${index} tick ${tick} usage`,
    finishReason: 'stop',
  };
}

function buildBatch(index: number, tick: number, batch: number): SessionEvent[] {
  const events: SessionEvent[] = [];
  for (let slot = 0; slot < batch; slot += 1) {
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

function mulberry32(seed: number): () => number {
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
    stats.latenciesMs.push(performance.now() - startedAt);
    stats.appends += 1;
    stats.eventsReturned += stored.length;
  } catch (error) {
    stats.latenciesMs.push(performance.now() - startedAt);
    const code = errorCodeOf(error);
    stats.rejections.set(code, (stats.rejections.get(code) ?? 0) + 1);
    stats.rejected += 1;
    if (code !== 'SQLITE_BUSY' && stats.firstUnexpected === undefined) {
      stats.firstUnexpected = error;
    }
  }
}

async function runAgent(
  context: AgentContext,
  store: SqliteRunEventStore,
  deadline: number,
  batch: number,
  stats: BenchStats,
): Promise<void> {
  let tick = 0;
  while (Date.now() < deadline) {
    await appendBatch(store, context, buildBatch(context.index, tick, batch), stats);
    tick += 1;
    await sleep(TICK_BASE_MS + (context.rng() * 2 - 1) * JITTER_MS);
  }
  const completed: SessionEvent = { type: 'run.completed', text: `run ${context.runId} finished` };
  await appendBatch(store, context, [completed], stats);
}

function startTimerProbe(overshoots: number[]): ReturnType<typeof setInterval> {
  let last = performance.now();
  return setInterval(() => {
    const now = performance.now();
    const drift = now - last - LOOP_INTERVAL_MS;
    overshoots.push(drift > 0 ? drift : 0);
    last = now;
  }, LOOP_INTERVAL_MS);
}

interface StorageProbe { rowsWritten: number; integrityCheck: string }

function probeStorage(handle: OrgSqliteHandle): StorageProbe {
  const count = handle.sqlite.query('SELECT COUNT(*) AS count FROM run_events').get() as
    | { count: number }
    | null;
  const integrity = handle.sqlite.query('PRAGMA integrity_check').all() as {
    integrity_check: string;
  }[];
  return {
    rowsWritten: count?.count ?? 0,
    integrityCheck: integrity.map((row) => row.integrity_check).join('; ') || 'unknown',
  };
}

async function main(): Promise<number> {
  const options = parseArgs(Bun.argv.slice(2));
  const home = mkdtempSync(join(tmpdir(), 'harnesys-p0-bench-'));
  const layout = new HostFsLayoutAdapter(benchConfig(home));
  let handle: OrgSqliteHandle | undefined;
  let store: SqliteRunEventStore | undefined;
  let loopTimer: ReturnType<typeof setInterval> | undefined;
  let rssTimer: ReturnType<typeof setInterval> | undefined;
  try {
    handle = openOrgSqlite(layout, ORG_ID);
    const activeHandle = handle;
    seedDatabase(activeHandle, options.agents);
    const activeStore = new SqliteRunEventStore({
      session: activeHandle,
      orgId: ORG_ID,
      transactions: new OrgTransactionStore(new SqlitePersistenceProvider(layout)),
    });
    store = activeStore;
    const stats: BenchStats = {
      latenciesMs: [],
      overshootMs: [],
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
    loopTimer = startTimerProbe(stats.overshootMs);
    const loopHistogram = monitorEventLoopDelay({ resolution: 10 });
    loopHistogram.enable();
    const startedAt = performance.now();
    const deadline = Date.now() + options.minutes * 60_000;
    await Promise.all(
      contexts.map((context) => runAgent(context, activeStore, deadline, options.batch, stats)),
    );
    const durationMs = performance.now() - startedAt;
    loopHistogram.disable();
    stats.eventLoopDelay = {
      p50: loopHistogram.percentile(50) / 1e6,
      p95: loopHistogram.percentile(95) / 1e6,
      p99: loopHistogram.percentile(99) / 1e6,
      max: loopHistogram.max / 1e6,
      samples: loopHistogram.count,
    };
    if (loopTimer !== undefined) {
      clearInterval(loopTimer);
      loopTimer = undefined;
    }
    stats.rssBytes.push(process.memoryUsage().rss);
    activeStore.close();
    store = undefined;
    const probe = probeStorage(activeHandle);
    const report = buildReport({
      params: {
        minutes: options.minutes, agents: options.agents, batch: options.batch,
        seed: JITTER_SEED, orgId: ORG_ID, databasePath: layout.orgDbPath(ORG_ID),
        profile: PROFILE,
      },
      stats,
      durationMs,
      rowsWritten: probe.rowsWritten,
      integrityCheck: probe.integrityCheck,
    });
    process.stdout.write(
      `p0 run-event bench | agents=${options.agents} batch=${options.batch} minutes=${options.minutes} seed=${JITTER_SEED}\n`,
    );
    process.stdout.write(
      `profile=${report.params.profile} (prepare/observe are no-ops; storage path only, not a full-server figure)\n`,
    );
    process.stdout.write(`${renderTable(report)}\n\n${JSON.stringify(report, null, 2)}\n`);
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
    if (loopTimer !== undefined) {
      clearInterval(loopTimer);
    }
    if (rssTimer !== undefined) {
      clearInterval(rssTimer);
    }
    await store?.close();
    handle?.sqlite.close();
    invalidateOrgSqliteCache(layout, ORG_ID);
    rmSync(home, { recursive: true, force: true });
  }
}

try {
  process.exitCode = await main();
} catch (error) {
  const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.stderr.write(`p0-bench failed: ${detail}\n`);
  process.exitCode = 2;
}
