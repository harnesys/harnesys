import { Database } from 'bun:sqlite';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { ThreadHistoryPageAdapter } from '../apps/server/src/app/infra/thread/thread-history-page.adapter.ts';
import type { OrgSession } from '../apps/server/src/app/infra/persistence/persistence-provider.ts';
import { PersistenceProvider } from '../apps/server/src/app/infra/persistence/persistence-provider.ts';
import type { OrgDB } from '../apps/server/src/app/infra/persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../apps/server/src/app/infra/persistence/sqlite/bun-sqlite-dialect.ts';

interface Args {
  db: string;
  orgId: string;
  threadId: string | null;
  iterations: number;
}

interface RunRow {
  run_id: string;
  thread_id: string;
  status: string;
  agent_name: string;
  last_seq: number;
  created_at: string;
  updated_at: string;
}

interface EventRow {
  type: string;
  thread_seq: number;
  run_id: string | null;
  seq: number | null;
  metadata: string | null;
}

interface RunProfile {
  runId: string;
  status: string;
  agentName: string;
  events: number;
  bytes: number;
  deltas: number;
  nonDeltas: number;
  usage: number;
  tools: number;
  toolBoundaries: number;
  startSeq: number;
  endSeq: number;
  estimatedCommits: number;
  estimatedChunks: number;
  estimatedSnapshotBytes: number;
  boundarySnapshotBytes: number;
}

const DELTA_TYPES = new Set(['text-delta', 'reasoning-delta']);
const PASSTHROUGH_TYPES = new Set([
  'text-delta',
  'reasoning-delta',
  'reasoning-start',
  'reasoning-end',
  'model.stats',
  'source',
  'file',
]);
const CHUNK_DELTAS = 6;
const SNAPSHOT_FRAME_BYTES = 2048;

function latestOrgDb(): string {
  const root = join(homedir(), '.harnesys-dev', 'orgs');
  let best: { path: string; size: number } | null = null;
  for (const entry of readdirSync(root)) {
    const path = join(root, entry, 'org.db');
    if (!existsSync(path)) {
      continue;
    }
    const size = statSync(path).size;
    if (best === null || size > best.size) {
      best = { path, size };
    }
  }
  if (best === null) {
    throw new Error(`no org.db under ${root}`);
  }
  return best.path;
}

function parseArgs(argv: string[]): Args {
  const values = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index] ?? '';
    const value = argv[index + 1];
    if (!flag.startsWith('--') || value === undefined) {
      throw new Error(`usage: bun scripts/profile-run-persistence.ts --db <path> [--org <id>] [--thread <id>] [--iterations <n>]`);
    }
    values.set(flag.slice(2), value);
  }
  const db = values.get('db') ?? latestOrgDb();
  const inferredOrg = db.split('/orgs/')[1]?.split('/')[0];
  return {
    db,
    orgId: values.get('org') ?? inferredOrg ?? 'org',
    threadId: values.get('thread') ?? null,
    iterations: Number(values.get('iterations') ?? '20'),
  };
}

function busiestThread(sqlite: Database): { threadId: string; events: number } {
  const row = sqlite
    .query(
      'SELECT thread_id AS threadId, COUNT(*) AS events FROM run_events GROUP BY thread_id ORDER BY events DESC LIMIT 1',
    )
    .get() as { threadId: string; events: number } | null;
  if (row === null) {
    throw new Error('no run_events rows');
  }
  return row;
}

function metadataText(metadata: string | null, key: string): string {
  if (metadata === null) {
    return '';
  }
  try {
    const parsed = JSON.parse(metadata) as Record<string, unknown>;
    const value = parsed[key];
    return typeof value === 'string' ? value : '';
  } catch {
    return '';
  }
}

function estimateSnapshotWrites(events: readonly EventRow[]): {
  commits: number;
  chunks: number;
  bytes: number;
  boundaryBytes: number;
} {
  const messages: Array<Record<string, unknown>> = [];
  let deltaRun = 0;
  let commits = 0;
  let chunks = 0;
  let bytes = 0;
  let boundaryBytes = 0;
  let lastSize = SNAPSHOT_FRAME_BYTES;
  const sizeOf = (): number => {
    const payload = JSON.stringify({ sessionId: 'thread', state: { messages }, cursor: {} });
    return payload.length + SNAPSHOT_FRAME_BYTES;
  };
  const write = (boundary: boolean): void => {
    lastSize = sizeOf();
    bytes += lastSize;
    if (boundary) {
      boundaryBytes += lastSize;
    }
  };
  for (const event of events) {
    if (DELTA_TYPES.has(event.type)) {
      deltaRun += 1;
      if (deltaRun % CHUNK_DELTAS === 0) {
        commits += 1;
        chunks += 1;
        write(false);
      }
      continue;
    }
    deltaRun = 0;
    if (event.type === 'user') {
      messages.push({ role: 'user', content: metadataText(event.metadata, 'text') });
    }
    if (event.type === 'model.usage') {
      messages.push({
        role: 'assistant',
        content: metadataText(event.metadata, 'text'),
        reasoning: metadataText(event.metadata, 'reasoning'),
      });
    }
    if (PASSTHROUGH_TYPES.has(event.type)) {
      continue;
    }
    commits += 1;
    const boundary =
      event.type === 'model.usage' ||
      event.type === 'compaction' ||
      event.type === 'tool' ||
      event.type === 'run.completed' ||
      event.type === 'run.failed' ||
      event.type === 'run.cancelled' ||
      event.type === 'ask';
    write(boundary);
  }
  return { commits, chunks, bytes, boundaryBytes: boundaryBytes === 0 ? lastSize : boundaryBytes };
}

function profilesOf(sqlite: Database, threadId: string): RunProfile[] {
  const runs = sqlite
    .query(
      `SELECT run_id, thread_id, status, agent_name, last_seq, created_at, updated_at
       FROM runs WHERE thread_id = ? ORDER BY created_at`,
    )
    .all(threadId) as RunRow[];
  const rows = sqlite
    .query(
      `SELECT type, thread_seq, run_id, seq, metadata FROM run_events
       WHERE thread_id = ? ORDER BY thread_seq`,
    )
    .all(threadId) as EventRow[];
  const byRun = new Map<string, EventRow[]>();
  for (const row of rows) {
    if (row.run_id === null) {
      continue;
    }
    const list = byRun.get(row.run_id) ?? [];
    list.push(row);
    byRun.set(row.run_id, list);
  }
  return runs.map((run) => {
    const events = byRun.get(run.run_id) ?? [];
    const estimate = estimateSnapshotWrites(events);
    let bytes = 0;
    let deltas = 0;
    let usage = 0;
    let tools = 0;
    let toolBoundaries = 0;
    for (const event of events) {
      bytes += (event.metadata ?? '').length;
      if (DELTA_TYPES.has(event.type)) {
        deltas += 1;
      }
      if (event.type === 'model.usage') {
        usage += 1;
      }
      if (event.type === 'tool') {
        tools += 1;
        const phase = metadataText(event.metadata, 'phase');
        if (phase === 'completed' || phase === 'failed' || phase === 'skipped') {
          toolBoundaries += 1;
        }
      }
    }
    return {
      runId: run.run_id,
      status: run.status,
      agentName: run.agent_name,
      events: events.length,
      bytes,
      deltas,
      nonDeltas: events.length - deltas,
      usage,
      tools,
      toolBoundaries,
      startSeq: events[0]?.thread_seq ?? 0,
      endSeq: events.at(-1)?.thread_seq ?? 0,
      estimatedCommits: estimate.commits,
      estimatedChunks: estimate.chunks,
      estimatedSnapshotBytes: estimate.bytes,
      boundarySnapshotBytes: estimate.boundaryBytes,
    };
  });
}

function explainPlan(sqlite: Database, orgId: string, threadId: string): void {
  const queries: Array<[string, string, unknown[]]> = [
    [
      'rootsBeforeOf',
      `SELECT r.run_id, r.start_thread_seq AS start_seq FROM runs r
       WHERE r.org_id = ? AND r.thread_id = ? AND r.start_thread_seq > 0
         AND r.start_thread_seq < ?
         AND (r.parent_run_id IS NULL
              OR NOT EXISTS (SELECT 1 FROM runs p WHERE p.run_id = r.parent_run_id AND p.org_id = ?))
       ORDER BY r.start_thread_seq DESC LIMIT 21`,
      [orgId, threadId, 1_000_000, orgId],
    ],
    [
      'rootSubtreeRunIdsOf',
      `SELECT run_id FROM runs
       WHERE org_id = ? AND root_run_id IN (SELECT run_id FROM runs WHERE org_id = ? LIMIT 3)`,
      [orgId, orgId],
    ],
    [
      'hiddenRunsBeforeOf',
      `SELECT COUNT(*) AS value FROM runs r
       WHERE r.org_id = ? AND r.thread_id = ? AND r.start_thread_seq > 0
         AND (r.parent_run_id IS NULL
              OR NOT EXISTS (SELECT 1 FROM runs p WHERE p.run_id = r.parent_run_id AND p.org_id = ?))
         AND r.start_thread_seq < ?`,
      [orgId, threadId, orgId, 1_000_000],
    ],
    [
      'pageRowsOf',
      `SELECT run_events.org_id, run_events.thread_id, run_events.thread_seq, run_events.run_id,
              run_events.seq, run_events.type, run_events.timestamp, run_events.metadata,
              run_events.client_event_id, run_events.conversational
       FROM run_events
       WHERE run_events.org_id = ? AND run_events.thread_id = ?
         AND run_events.run_id IN (SELECT run_id FROM runs WHERE org_id = ? AND thread_id = ? LIMIT 20)
       ORDER BY run_events.thread_seq`,
      [orgId, threadId, orgId, threadId],
    ],
  ];
  for (const [name, sql, params] of queries) {
    const plan = sqlite
      .query(`EXPLAIN QUERY PLAN ${sql}`)
      .all(...(params as never[])) as Array<{ detail: string }>;
    console.log(`\nEXPLAIN QUERY PLAN ${name}`);
    for (const row of plan) {
      console.log(`  ${row.detail}`);
    }
  }
}

class ReadonlyProvider extends PersistenceProvider {
  readonly dialect = 'sqlite' as const;
  private readonly sqlite: Database;
  private readonly orgId: string;
  private prepared = 0;

  constructor(dbPath: string, orgId: string) {
    super();
    this.sqlite = new Database(dbPath, { readonly: true });
    this.orgId = orgId;
    const prepare = this.sqlite.prepare.bind(this.sqlite);
    this.sqlite.prepare = ((sql: string) => {
      this.prepared += 1;
      return prepare(sql);
    }) as typeof this.sqlite.prepare;
  }

  override openOrg(orgId: string): Promise<OrgSession> {
    const kysely = createBunSqliteKysely<OrgDB>(this.sqlite);
    return Promise.resolve({
      orgId,
      dialect: 'sqlite',
      kysely,
      kyselyReader: kysely,
    });
  }

  resetStatements(): void {
    this.prepared = 0;
  }

  statementCount(): number {
    return this.prepared;
  }

  close(): void {
    this.sqlite.close();
  }
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) {
    return 0;
  }
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)] ?? 0;
}

async function timeListPage(
  provider: ReadonlyProvider,
  orgId: string,
  threadId: string,
  maxSeq: number,
  iterations: number,
): Promise<{ p50: number; p95: number; last: string; minStatements: number; maxStatements: number }> {
  const adapter = new ThreadHistoryPageAdapter(provider);
  const samples: number[] = [];
  const statements: number[] = [];
  let last = '';
  for (let index = 0; index < iterations; index += 1) {
    const before = maxSeq - index * 97 > 0 ? maxSeq - index * 97 : undefined;
    provider.resetStatements();
    const started = performance.now();
    const slice = await adapter.listPage(orgId, threadId, {
      limitRuns: 20,
      ...(before === undefined ? {} : { beforeThreadSeq: before }),
    });
    samples.push(performance.now() - started);
    statements.push(provider.statementCount());
    last = `${slice.events.length} events, min=${slice.minThreadSeq} max=${slice.maxThreadSeq} hiddenBefore=${slice.hiddenRunsBefore}`;
  }
  const sorted = [...samples].sort((left, right) => left - right);
  return {
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    last,
    minStatements: Math.min(...statements),
    maxStatements: Math.max(...statements),
  };
}

async function main(): Promise<void> {
  const args = parseArgs(Bun.argv.slice(2));
  const sqlite = new Database(args.db, { readonly: true });
  const thread =
    args.threadId === null
      ? busiestThread(sqlite)
      : {
          threadId: args.threadId,
          events: (
            sqlite
              .query('SELECT COUNT(*) AS count FROM run_events WHERE thread_id = ?')
              .get(args.threadId) as { count: number }
          ).count,
        };
  const profiles = profilesOf(sqlite, thread.threadId);
  const totals = profiles.reduce(
    (sum, profile) => ({
      events: sum.events + profile.events,
      bytes: sum.bytes + profile.bytes,
      deltas: sum.deltas + profile.deltas,
      commits: sum.commits + profile.estimatedCommits,
      snapshotBytes: sum.snapshotBytes + profile.estimatedSnapshotBytes,
      boundaryBytes: sum.boundaryBytes + profile.boundarySnapshotBytes,
    }),
    { events: 0, bytes: 0, deltas: 0, commits: 0, snapshotBytes: 0, boundaryBytes: 0 },
  );
  console.log(`db: ${args.db}`);
  console.log(`org: ${args.orgId}`);
  console.log(`thread: ${thread.threadId} (${thread.events} journal rows, ${profiles.length} runs)`);
  console.log('\nper-run journal profile');
  console.log(
    'runId                                  status     events   bytes  deltas  nonDelta usage tools toolBdr  start    end  commits snapshotB boundaryB',
  );
  for (const profile of profiles) {
    console.log(
      `${profile.runId}  ${profile.status.padEnd(9)} ${String(profile.events).padStart(6)} ${String(profile.bytes).padStart(7)} ${String(profile.deltas).padStart(7)} ${String(profile.nonDeltas).padStart(8)} ${String(profile.usage).padStart(5)} ${String(profile.tools).padStart(5)} ${String(profile.toolBoundaries).padStart(6)} ${String(profile.startSeq).padStart(6)} ${String(profile.endSeq).padStart(6)} ${String(profile.estimatedCommits).padStart(8)} ${String(profile.estimatedSnapshotBytes).padStart(9)} ${String(profile.boundarySnapshotBytes).padStart(9)}`,
    );
  }
  console.log('\ntotals');
  console.log(`  journal rows: ${totals.events}`);
  console.log(`  journal metadata bytes: ${totals.bytes}`);
  console.log(`  deltas: ${totals.deltas} (${((totals.deltas / Math.max(1, totals.events)) * 100).toFixed(1)}% of rows)`);
  console.log(`  estimated engine commits: ${totals.commits}`);
  console.log(`  estimated snapshot bytes (current: every commit): ${totals.snapshotBytes}`);
  console.log(`  estimated snapshot bytes (boundary-only): ${totals.boundaryBytes}`);
  const busiest = [...profiles].sort((left, right) => right.events - left.events)[0];
  if (busiest !== undefined) {
    console.log(`\nlargest turn: ${busiest.runId}`);
    console.log(
      `  ${busiest.events} journal rows, ${busiest.deltas} deltas, ${busiest.usage} model.usage, ${busiest.tools} tool rows (${busiest.toolBoundaries} boundaries)`,
    );
    console.log(
      `  ${busiest.estimatedChunks} estimated model.chunk commits; ${busiest.estimatedCommits} total commits`,
    );
    console.log(
      `  snapshot writes: bytes=${busiest.estimatedSnapshotBytes} current vs ${busiest.boundarySnapshotBytes} boundary-only`,
    );
    const upsertsCurrent = busiest.estimatedCommits;
    const upsertsBoundary = busiest.usage + busiest.toolBoundaries + 1;
    console.log(
      `  snapshot upserts: ${upsertsCurrent} current vs ${upsertsBoundary} boundary-only (ratio ${(upsertsCurrent / Math.max(1, upsertsBoundary)).toFixed(1)}x)`,
    );
  }
  const maxSeq = (
    sqlite
      .query('SELECT MAX(thread_seq) AS maxSeq FROM run_events WHERE thread_id = ?')
      .get(thread.threadId) as { maxSeq: number }
  ).maxSeq;
  explainPlan(sqlite, args.orgId, thread.threadId);
  const provider = new ReadonlyProvider(args.db, args.orgId);
  try {
    const timing = await timeListPage(
      provider,
      args.orgId,
      thread.threadId,
      maxSeq,
      args.iterations,
    );
    console.log('\nlistPage wall time');
    console.log(`  p50: ${timing.p50.toFixed(2)} ms`);
    console.log(`  p95: ${timing.p95.toFixed(2)} ms`);
    console.log(
      `  statements per listPage: min=${timing.minStatements} max=${timing.maxStatements}`,
    );
    console.log(`  last result: ${timing.last}`);
  } finally {
    provider.close();
    sqlite.close();
  }
}

await main();
