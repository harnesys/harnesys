import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { RUN_NON_TERMINAL } from '../packages/harnesys/src/constants.ts';
import type { SessionEvent } from '../packages/harnesys/src/ports/session-events.ts';
import type { AppConfig } from '../apps/server/src/config.schema.ts';
import { HostFsLayoutAdapter } from '../apps/server/src/app/infra/fs-layout/host-fs-layout.adapter.ts';
import {
  invalidateOrgSqliteCache, openOrgSqlite, type OrgSqliteHandle,
} from '../apps/server/src/app/infra/org-sqlite/org-sqlite-session.ts';
import {
  type AgentInsert, agentsTable, type RunInsert, runsTable, type ThreadInsert, threadsTable,
} from '../apps/server/src/app/infra/org-sqlite/schema/index.ts';
import { SqlitePersistenceProvider } from '../apps/server/src/app/infra/persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../apps/server/src/app/infra/persistence/transaction/org-transaction.store.ts';
import { SqliteRunEventStore } from '../apps/server/src/app/infra/runtime/sqlite-run-events.adapter.ts';
import {
  DEFAULT_LIST_LIMIT,
  DEFAULT_STALE_RUN_GRACE_MS,
  SqliteRunLifecycleStore,
} from '../apps/server/src/app/infra/runtime/sqlite-run-lifecycle.adapter.ts';
import {
  type Percentiles, percentilesOf, RSS_DELTA_LIMIT, type TargetCheck,
} from './p0-bench-report.ts';

const ORG_ID = 'org-p2-bench';
const PROFILE = 'persistence-only-read-loop';
const JITTER_SEED = 0x5eed;
const AGENT_SEED_STRIDE = 7919;
const TICK_BASE_MS = 200;
const JITTER_MS = 40;
const READ_INTERVAL_MS = 20;
const RSS_INTERVAL_MS = 5_000;
const BATCH = 8;
const AGENT_CHOICES = [10, 50, 100] as const;
const LIST_ROWS = 60;
const CHILD_ROWS = 10;
const OPEN_CLAIMS = 10;
const DONE_CLAIMS = 10;
const STALE_UPDATED_AGE_MS = 2 * 60 * 60 * 1000;
const APPEND_P95_LIMIT_MS = 11.4;
const LOOP_P99_LIMIT_MS = 10;
const READ_OVERHEAD_LIMIT_PERCENT = 20;

const READ_NAMES = [
  'get',
  'activeByThread',
  'childrenByParent',
  'listClaimable',
  'listDueTimers',
  'listWaitingAwait',
  'listStaleRunning',
] as const;

type ReadName = (typeof READ_NAMES)[number];

interface BenchOptions { minutes: number; agents: number; out?: string }

interface AgentContext { index: number; runId: string; epoch: number; rng: () => number }

interface ReadTargets { getRun: string; activeThread: string; parentRun: string }

interface ReadLatencies { kyselyMs: number[]; rawMs: number[] }

type ReadLatencyMap = Record<ReadName, ReadLatencies>;

interface BenchStats {
  appendLatenciesMs: number[];
  read: ReadLatencyMap;
  loopOvershootMs: number[];
  eventLoopDelay: Percentiles & { samples: number };
  rssBytes: number[];
  rejections: Map<string, number>;
  rejected: number;
  appends: number;
  eventsSent: number;
  eventsReturned: number;
  firstUnexpected?: unknown;
}

interface LatencySummary extends Percentiles { count: number }

interface ReadDefinition {
  name: ReadName;
  sql: string;
  params: (targets: ReadTargets, now: number) => (string | number)[];
  kysely: (
    store: SqliteRunLifecycleStore,
    targets: ReadTargets,
    now: number,
  ) => Promise<unknown>;
}

interface P2Params {
  minutes: number;
  agents: number;
  batch: number;
  readIntervalMs: number;
  seed: number;
  orgId: string;
  databasePath: string;
  profile: string;
}

interface ReadOverhead {
  kyselyP95Ms: number;
  rawP95Ms: number;
  overheadPercent: number;
  limitPercent: number;
  flagged: boolean;
}

interface ReadReport {
  all: { kysely: LatencySummary; raw: LatencySummary };
  byQuery: Record<ReadName, { kysely: LatencySummary; raw: LatencySummary }>;
  overhead: ReadOverhead;
}

interface P2BenchReport {
  params: P2Params;
  durationMs: number;
  appends: LatencySummary;
  reads: ReadReport;
  loop: { eventDelay: LatencySummary; readOvershoot: LatencySummary };
  rejections: { total: number; byCode: Record<string, number> };
  rssBytes: { first: number; min: number; max: number; last: number; delta: number };
  throughput: {
    appends: number;
    eventsSent: number;
    eventsReturned: number;
    appendsPerSecond: number;
    eventsSentPerSecond: number;
  };
  storage: { rowsWritten: number; integrityCheck: string };
  targets: TargetCheck[];
  pass: boolean;
}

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
  const known = new Set(['minutes', 'agents', 'out']);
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
  if (!(AGENT_CHOICES as readonly number[]).includes(agents)) {
    throw new Error(`invalid agents: ${agents}; expected ${AGENT_CHOICES.join('/')}`);
  }
  const out = values.get('out');
  return { minutes, agents, ...(out === undefined ? {} : { out }) };
}

function benchConfig(home: string): AppConfig {
  const githubApp = {
    appId: '', privateKey: '', clientId: '', clientSecret: '', webhookSecret: '', appSlug: '',
  };
  return {
    environment: 'bench',
    server: { host: '127.0.0.1', port: 0, api: { prefix: 'api', version: undefined } },
    app: { name: 'p2-bench', version: '0.0.0' },
    harnesys: { home, masterKey: '', publicUrl: '' },
    githubApp,
  };
}

function agentIdOf(index: number): string { return `agent-${index}`; }

function threadIdOf(index: number): string { return `thread-${index}`; }

function runIdOf(index: number): string { return `run-${index}`; }

function threadRow(id: string, at: string): ThreadInsert {
  return { id, orgId: ORG_ID, title: id, kind: 'chat', createdAt: at, updatedAt: at, lastReadAt: at };
}

function seedDatabase(handle: OrgSqliteHandle, agents: number, now: number): ReadTargets {
  const iso = new Date(now).toISOString();
  const oldIso = new Date(now - STALE_UPDATED_AGE_MS).toISOString();
  const agentRows: AgentInsert[] = [];
  const threadRows: ThreadInsert[] = [];
  const runRows: RunInsert[] = [];
  const addRun = (run: RunInsert): void => { runRows.push(run); };
  for (let index = 0; index < agents; index += 1) {
    const id = agentIdOf(index);
    const name = `Bench Agent ${index}`;
    agentRows.push({
      id, orgId: ORG_ID, name, role: 'bench', instructions: 'bench', model: 'p2-bench',
      createdAt: iso, updatedAt: iso,
    });
    const threadId = threadIdOf(index);
    threadRows.push(threadRow(threadId, iso));
    addRun({
      runId: runIdOf(index), threadId, agentId: id, agentName: name, status: 'running',
      attempt: 1, leaseInstanceId: 'bench-reader', leaseExpiresAt: now + 600_000,
      leaseEpoch: 1, lastSeq: 0, createdAt: iso, updatedAt: iso,
    });
  }
  threadRows.push(threadRow('bench-parent-thread', oldIso));
  addRun({
    runId: 'bench-parent', threadId: 'bench-parent-thread', agentName: 'bench', status: 'completed',
    attempt: 1, leaseEpoch: 1, lastSeq: 0, createdAt: oldIso, updatedAt: oldIso,
  });
  for (let index = 0; index < CHILD_ROWS; index += 1) {
    const createdAt = new Date(now - 30_000 + index).toISOString();
    addRun({
      runId: `bench-child-${index}`, threadId: 'bench-parent-thread', agentName: 'bench',
      status: 'completed', parentRunId: 'bench-parent', attempt: 1, leaseEpoch: 1, lastSeq: 0,
      createdAt, updatedAt: createdAt,
    });
  }
  for (let index = 0; index < LIST_ROWS; index += 1) {
    const claimThread = `bench-claim-thread-${index}`;
    threadRows.push(threadRow(claimThread, iso));
    addRun({
      runId: `bench-claim-${index}`, threadId: claimThread, agentName: 'bench', status: 'queued',
      attempt: 1, leaseEpoch: 0, lastSeq: 0, createdAt: iso, updatedAt: iso,
    });
    const dueThread = `bench-due-thread-${index}`;
    threadRows.push(threadRow(dueThread, iso));
    addRun({
      runId: `bench-due-${index}`, threadId: dueThread, agentName: 'bench', status: 'waiting',
      waitFireAt: now - 60_000 + index, attempt: 1, leaseEpoch: 0, lastSeq: 0,
      createdAt: iso, updatedAt: iso,
    });
    const wakeThread = `bench-wake-thread-${index}`;
    threadRows.push(threadRow(wakeThread, iso));
    addRun({
      runId: `bench-wake-${index}`, threadId: wakeThread, agentName: 'bench', status: 'waiting',
      wakeKey: `wake-${index}`, attempt: 1, leaseEpoch: 0, lastSeq: 0, createdAt: iso,
      updatedAt: new Date(now - 60_000 + index).toISOString(),
    });
    const staleThread = `bench-stale-thread-${index}`;
    threadRows.push(threadRow(staleThread, oldIso));
    addRun({
      runId: `bench-stale-${index}`, threadId: staleThread, agentName: 'bench', status: 'running',
      attempt: 1, leaseEpoch: 0, lastSeq: 0, createdAt: oldIso,
      updatedAt: new Date(now - STALE_UPDATED_AGE_MS + index).toISOString(),
    });
  }
  handle.db.insert(agentsTable).values(agentRows).run();
  handle.db.insert(threadsTable).values(threadRows).run();
  handle.db.insert(runsTable).values(runRows).run();
  const insertClaim = handle.sqlite.prepare(
    'INSERT INTO event_claims (run_id, node_id, lease_until, token, done_at) VALUES (?, ?, ?, ?, ?)',
  );
  for (let index = 0; index < OPEN_CLAIMS + DONE_CLAIMS; index += 1) {
    const doneAt = index < OPEN_CLAIMS ? null : iso;
    insertClaim.run(`bench-stale-${index}`, 'node-bench', iso, `token-${index}`, doneAt);
  }
  insertClaim.finalize();
  return { getRun: runIdOf(0), activeThread: threadIdOf(0), parentRun: 'bench-parent' };
}

const RUN_NON_TERMINAL_PLACEHOLDERS = RUN_NON_TERMINAL.map(() => '?').join(', ');

const READ_DEFINITIONS: readonly ReadDefinition[] = [
  {
    name: 'get',
    sql: 'SELECT * FROM runs WHERE run_id = ?',
    params: (targets) => [targets.getRun],
    kysely: (store, targets) => store.get(targets.getRun),
  },
  {
    name: 'activeByThread',
    sql: `SELECT * FROM runs WHERE thread_id = ? AND parent_run_id IS NULL AND status IN (${RUN_NON_TERMINAL_PLACEHOLDERS}) ORDER BY created_at DESC LIMIT 1`,
    params: (targets) => [targets.activeThread, ...RUN_NON_TERMINAL],
    kysely: (store, targets) => store.activeByThread(targets.activeThread),
  },
  {
    name: 'childrenByParent',
    sql: 'SELECT * FROM runs WHERE parent_run_id = ? ORDER BY created_at ASC',
    params: (targets) => [targets.parentRun],
    kysely: (store, targets) => store.childrenByParent(targets.parentRun),
  },
  {
    name: 'listClaimable',
    sql: `SELECT * FROM runs WHERE status = 'queued' AND parent_run_id IS NULL AND NOT EXISTS (SELECT 1 FROM event_claims WHERE event_claims.run_id = runs.run_id AND event_claims.done_at IS NULL) ORDER BY created_at ASC LIMIT ?`,
    params: () => [DEFAULT_LIST_LIMIT],
    kysely: (store) => store.listClaimable(),
  },
  {
    name: 'listDueTimers',
    sql: `SELECT * FROM runs WHERE status = 'waiting' AND wait_fire_at IS NOT NULL AND wait_fire_at <= ? ORDER BY wait_fire_at ASC LIMIT ?`,
    params: (_targets, now) => [now, DEFAULT_LIST_LIMIT],
    kysely: (store, _targets, now) => store.listDueTimers({ now }),
  },
  {
    name: 'listWaitingAwait',
    sql: `SELECT * FROM runs WHERE status = 'waiting' AND wake_key IS NOT NULL ORDER BY updated_at ASC LIMIT ?`,
    params: () => [DEFAULT_LIST_LIMIT],
    kysely: (store) => store.listWaitingAwait(),
  },
  {
    name: 'listStaleRunning',
    sql: `SELECT * FROM runs WHERE status = 'running' AND parent_run_id IS NULL AND (lease_expires_at IS NULL OR lease_expires_at < ?) AND updated_at < ? AND NOT EXISTS (SELECT 1 FROM event_claims WHERE event_claims.run_id = runs.run_id AND event_claims.done_at IS NULL) ORDER BY updated_at ASC LIMIT ?`,
    params: (_targets, now) => [
      now - DEFAULT_STALE_RUN_GRACE_MS,
      new Date(now - DEFAULT_STALE_RUN_GRACE_MS).toISOString(),
      DEFAULT_LIST_LIMIT,
    ],
    kysely: (store, _targets, now) => store.listStaleRunning({ now }),
  },
];

function emptyReadLatencyMap(): ReadLatencyMap {
  return {
    get: { kyselyMs: [], rawMs: [] },
    activeByThread: { kyselyMs: [], rawMs: [] },
    childrenByParent: { kyselyMs: [], rawMs: [] },
    listClaimable: { kyselyMs: [], rawMs: [] },
    listDueTimers: { kyselyMs: [], rawMs: [] },
    listWaitingAwait: { kyselyMs: [], rawMs: [] },
    listStaleRunning: { kyselyMs: [], rawMs: [] },
  };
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

function buildBatch(index: number, tick: number): SessionEvent[] {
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

async function runAgent(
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
  await appendBatch(store, context, [{ type: 'run.completed', text: `run ${context.runId} finished` }], stats);
}

async function runReadLoop(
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

function buildReport(input: {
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

function renderTable(report: P2BenchReport): string {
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
    ['append p95 (ms)', formatNumber(appends.p95), `< ${APPEND_P95_LIMIT_MS}`, result('append p95')],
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
    ['loop delay p99 (ms)', formatNumber(loop.p99), `< ${LOOP_P99_LIMIT_MS}`, result('event loop delay p99')],
    ['read loop overshoot p99 (ms)', formatNumber(report.loop.readOvershoot.p99), '', ''],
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

function renderReadTable(report: P2BenchReport): string {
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

function failureLines(report: P2BenchReport): string[] {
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

async function main(): Promise<number> {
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
    const transactions = new OrgTransactionStore(new SqlitePersistenceProvider(layout));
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
        minutes: options.minutes, agents: options.agents, batch: BATCH,
        readIntervalMs: READ_INTERVAL_MS, seed: JITTER_SEED, orgId: ORG_ID,
        databasePath: layout.orgDbPath(ORG_ID), profile: PROFILE,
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

try {
  process.exitCode = await main();
} catch (error) {
  const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.stderr.write(`p2-bench failed: ${detail}\n`);
  process.exitCode = 2;
}
