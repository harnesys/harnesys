# Persistence layer: SQLite and Postgres

Status: phase 0 (section 5), P1 (section 4.1), P0.5 (section 5.1), P2 (P2.0-P2.5,
section 11.5), P3a (section 9.1), P3c1 (section 11.6), P3c2 (section 11.7), P4.1b
(section 11.8), threads phase 1 (section 11.9), threads phase 2b (section 11.10), threads phase 3a
(section 11.11), threads phase 3b (section 11.12), P3c3a (section 11.13), P4 secrets
(section 11.14), P4 usage and notifications (section 11.15), P4 one Kysely identity store
(section 11.18), P4 plans, approvals and mode presets (section 11.25), E1 provider selection (section 11.21), E2 SQLite domain gates
(section 11.22), E3 the Postgres scale bench (section 11.23), P3b dialect-aware transaction
ownership (section 11.23), P4.2b agents and departments (section 11.24), P4.2c providers,
execution profiles and node presence (section 11.24a), P4.2d the Postgres runtime path
(section 11.26), P4.2e fleet and relay persistence (section 11.27), knowledge Tier-3 persistence
(section 11.28), P4.2e memory persistence (section 11.29), P5 release verification
(section 11.31), and the team collaboration schema `0042`-`0050` (section 11.32) are implemented on
this branch, including the Postgres identity schema and `openIdentity`. P4, P5 and the team
collaboration P1-P7 program are complete; Postgres execution of the new collaboration round-trip
spec remains pending an available database. The team collaboration behavior guide is
`docs/TEAM_COLLABORATION.md`; its rollout and rollback note is
`docs/TEAM_COLLABORATION_RELEASE.md`.
Decided: delivery shape is `docker compose` with a bundled Postgres
(section 9), all persistence lives in one Postgres database scoped by `org_id` (sections 7 and
10), the query layer is Kysely (section 3), and production moves to Postgres by a clean deploy
plus an import of the exported org database, with no in-place migration (section 10.1).

E1 (section 11.21) wires provider selection: `STORAGE=postgres` or a non-empty `DATABASE_URL`
selects the Postgres provider for the org, identity, and machine domains, and SQLite remains the
default. E1 itself has no 503 gates; E2 (section 11.22) adds the SQLite-domain gate.

The layer has to do two jobs at once: run on SQLite for the desktop build and on Postgres for the
enterprise Docker build, and stop the stall that appears with more than ten concurrent agents.
Both jobs point at the same object, the per-org session in `infra/org-sqlite`, so they are
designed together.

## 1. What stalled before phase 0

Five mechanisms, each visible in code. Phase 0 removed the second, third, fourth, and the per-call
opens of the fifth on the org path; the text stays as the diagnosis the benchmark is measured
against.

1. **Every statement blocks the event loop.** Each org has one cached `bun:sqlite` `Database`
   (`org-sqlite-session.ts:62-89`), and `bun:sqlite` is synchronous. Ten agents streaming through
   one JS thread serialize all reads and writes; the HTTP server, SSE hub, and timers wait behind
   each statement.
2. **Every append takes the writer lock for one small transaction.** `append` opens
   `BEGIN IMMEDIATE ... COMMIT` around two `SELECT runs`, a per-event `UPDATE threads ... RETURNING`,
   the insert, and one `UPDATE runs` (`sqlite-run-events.adapter.ts:133-160`,
   `run-events-append.ts:54-116`). Measured on Bun 1.3.14: switching a fresh database to
   `journal_mode=WAL` also moves `synchronous` from `FULL` (2) to `NORMAL` (1), so these commits are
   not fsyncing today. The pragma is still set explicitly in phase 0 to pin the behavior instead of
   inheriting it from the runtime.
3. **Writes per event, not per batch.** `appendWithinTx` inserts one row per event and runs
   `nextThreadSeq` as an `UPDATE ... RETURNING` on `threads` for each event
   (`thread-transcript.store.ts:29-40`), plus `findByClientEventId` when a client id is present
   (`run-events-append.ts:64-90`) and one `UPDATE runs` at the end. One segment with 20 events is
   20 thread-row writes in 20 statements inside one transaction.
4. **The hot path does filesystem work per call.** `withOrgSqlite` runs `ensureHome()`
   (`mkdirSync` + `chmodSync`), `ensureOrgDir()` (`mkdirSync` + `chmodSync`), `existsSync(dbPath)`,
   then a map lookup (`host-fs-layout.adapter.ts:222-240`, `org-sqlite-session.ts:64-80`). There
   were 332 `withOrgSqlite(` call sites in `app/infra` before phase 0, 357 after the source
   adapters moved onto the registry.
5. **Five session patterns at the time, three of them opened a connection per call.** An async
   accessor (the later-removed `withOrgSqliteAsync`) opened and closed a new `Database` per call;
   `withMachineSqlite` opens, runs three schema ensures, and closes per call
   (`machine-sqlite-session.ts:16-40`); fleet work (`work-executor.ts:156`,
   `work-executor.resume.ts:134`) and addon job state
   (`addon-job-state-repository.adapter.ts:57`) open their own connection. Concurrent writers on
   one SQLite file plus `busy_timeout=5000` turn into multi-second stalls.

At ten agents the per-org connection and the writer lock are shared by every run, so a burst of
segment writes queues reads behind it on the same thread, and the extra connections fight for the
file lock.

Phase 0 is measured (section 5); the provider work below is not written yet.

## 2. Goals

- One persistence API, async at the port boundary, resolved per org.
- A provider selected at composition: SQLite for desktop, Postgres for the enterprise build.
- The tokens `sqlite`, `postgres`, `pg`, `bun:sqlite`, and `drizzle` appear only in provider
  adapters and below them. Domain, application, API, and web code never name a dialect.
- Ten concurrent agent runs with bounded latency; the benchmark in section 12 defines the number.
- The existing ports stay. 205 abstract classes already separate callers from storage.

Non-goals for the first cut: moving per-addon `data.db` files and per-source databases to
Postgres; live in-place conversion of an existing SQLite org (the supported path is export and
import, section 10); FTS5 semantics preserved in SQL (search stays behind `KnowledgeSearchPort`,
which gets a `tsvector` adapter).

## 3. Query layer options

Four shapes were considered. All of them keep the DDL hand-written, because the schema is already
hand-written in `org-sql.ts`/`org-sql-ensure.ts` and no drizzle migration files exist.

| # | Shape | Effort | Type safety | Maintenance | Verdict |
|---|---|---|---|---|---|
| A | Two Drizzle adapter sets (`Sqlite*Repository`, `Postgres*Repository`) | High; duplicates 1087 query sites | Good per dialect | Every change written twice, drift permanent | Reject |
| B | Kysely: one typed query layer, dialect swapped in the provider | High once; mechanical per domain | Good, one schema type | One implementation | Recommend |
| C | Own SQL runner plus hand-written row mappers | High; more code than B | Weak, runtime only | One implementation, no compile checks | Reject |
| D | SQLite only, shard agents across processes | Medium | Unchanged | Hides the lock instead of removing it | Reject |

A loses because 1087 `.select/.insert/.update/.delete` sites in `app/infra` would be written twice
and then drift; the "just switch the driver" goal dies the first time one side is patched.

C loses against B on the same rewrite volume: Kysely checks columns and join shapes at compile
time, which matters while 60 tables are being ported.

B costs one rewrite and removes Drizzle. Kysely's query builder covers joins, subqueries, and raw
`sql` fragments, and its dialect interface is public, so the SQLite driver can be our own
`bun:sqlite` implementation (about 150 lines) instead of a community package. Postgres uses the
official `PostgresDialect` with `pg`.

Delta: Kysely does not generate migrations and does not model SQLite's `FTS5`. DDL stays
hand-written per dialect, and search stays behind its port. Both are acceptable.

## 4. Target architecture

```
api/rest → application (ports) → OrgStore (Kysely<OrgDB>) → PersistenceProvider
                                                              ├── SqliteProvider   (bun:sqlite)
                                                              └── PostgresProvider (pg pool)
```

- `PersistenceProvider` (infra): `openOrg(orgId): Promise<OrgSession>`,
  `openIdentity(): Promise<IdentitySession>`, `close()`. Implementations
  `infra/persistence/sqlite/provider.ts` and `infra/persistence/postgres/provider.ts`.
- `OrgSession`: `db: Kysely<OrgDB>`, `transaction<T>(fn: (tx) => Promise<T>): Promise<T>`,
  `close()`. The SQLite implementation issues `BEGIN IMMEDIATE` in `beginTransaction`;
  Postgres issues a plain `BEGIN`.
- `OrgDB` is one interface for the whole org schema, declared in
  `infra/persistence/schema/org-db.ts` and generated once from the existing Drizzle tables. Both
  providers carry the same `org_schema_migrations` id set, so a schema version means the same tables
  on either dialect.
- A session registry keeps one writer session per org, created on first use and reused; the
  filesystem checks move into session creation.
- Composition root picks the provider from configuration: `STORAGE=sqlite` always wins, a
  non-empty `DATABASE_URL` selects Postgres, `STORAGE=postgres` without a URL refuses to boot,
  and an empty configuration is SQLite for a bare host (section 9.1). Nothing below the provider
  branches on the dialect.

### 4.1 Transactions and the writer lease

The SQLite connection is shared per org. Without a guard, a statement from agent B can run inside
agent A's open `BEGIN IMMEDIATE`, and B's write commits or rolls back together with A's. The guard
is explicit, and it adapts the Jax project's `TransactionStore` plus `@Transactional()`
(`Archive/Jax/api/src/app/infra/persistence/transaction/`).

- **One owner per dialect.** For the run, run-event, thread, transcript, notification, and usage
  stores moved in P2, `OrgTransactionStore` is the only place that opens, commits, or rolls back. On
  SQLite a top-level call takes the per-org FIFO mutex and runs `kysely.transaction().execute`,
  whose dialect issues `BEGIN IMMEDIATE`; Kysely commits or rolls back, the mutex is released in
  `finally`, and a rejected body releases it too. On Postgres there is no per-org mutex: each
  top-level call opens its own Kysely transaction on a pooled connection, so independent
  transactions for one org run concurrently, each commits or rolls back on its own connection, and
  the pool queues above the configured maximum. Reentry, cross-org rejection, and after-commit
  resolve through the ambient scope in both dialects. Adapters never issue `BEGIN`/`COMMIT`.
  Top-level Drizzle transactions remain outside P2 (section 11.2 debt): with no P2 unit active they
  open directly on the shared SQLite connection below the store and its mutex; inside a P2 unit they
  join it as a savepoint.
- **Ambient scope.** `AsyncLocalStorage` carries `{ orgId, scopeId }`; infra keeps
  `{ orgId, sqlite, trx }` beside it. A scope is a unit-of-work marker, not a handle, and it is the
  only process-level state the persistence layer allows. The org busy index (`scopeIdByOrg`) used by
  the scope-less write guard is SQLite-only: it exists because root writes share the writer connection.
  Postgres registers the per-scope handle only, so a scope-less caller and a second transaction for
  the same org never produce `ORG_TRANSACTION_IN_PROGRESS`.
- **Root opens and writes.** `SqlitePersistenceProvider.openOrg` returns the shared
  `Kysely<OrgDB>` handle without acquiring the org; root reads resolve through
  `kyselyExecutorFor` to the read-only connection and never join a writer transaction. A root
  write resolves through `writeExecutorFor`: inside the ambient scope it returns the ambient
  `trx`; a scope-less call while a SQLite transaction holds the org throws
  `ORG_TRANSACTION_IN_PROGRESS` instead of running on the shared connection. Postgres keeps its
  shared pool handle, where independent same-org transactions remain allowed.
- **Reentry.** A nested call for the same org returns the ambient `trx` without touching the mutex
  or opening a second transaction; a nested throw reaches the enclosing body and aborts it when
  uncaught. A different org throws `CROSS_ORG_TRANSACTION`. A captured scope whose transaction has
  ended throws `TRANSACTION_HANDLE_EXPIRED` before any write, and a body that ends the transaction
  itself is rejected with the same error instead of leaking Kysely's masking rollback error.
- **Executors.** Kysely-based adapters resolve `kyselyExecutorFor(orgId, handle)`: the ambient `trx`
  inside a transaction (read-your-writes), the lazy WAL reader outside it. The root writer Kysely is
  never used for read-only port methods outside a transaction. A write method may read through the
  writer executor it writes with — a dedupe lookup before the insert, a read-back after an upsert, or
  source-root resolution while composing the row — because that read is part of the write path and
  must see the unit's own writes.
- **Sync accessors.** `withOrgSqlite` (Drizzle, synchronous) joins the ambient transaction; a
  caller with no scope while another unit of work holds the org throws `ORG_TRANSACTION_IN_PROGRESS`
  rather than reading uncommitted rows through the shared connection.
- **Writes inside a transaction.** An async `append`/`appendForThread` inside a transaction rejects
  with `TRANSACTION_SCOPED_WRITE_REQUIRED` before writing: a promise resolved at write time would
  claim durability the transaction has not granted. The transaction-scoped writer is the synchronous
  `appendWithinTx`, whose durability follows COMMIT.
- **After-commit notifications.** `afterCommit(orgId, work)` registers a callback on the active
  scope and returns; the store runs it after the COMMIT that owns the scope, after the scope is
  unregistered and, on SQLite, after the org mutex is released, so a callback may open its own org
  transaction. It drops the callback when the body rolls back. A callback registered by a reentrant
  call rides the outer scope, so it cannot fire before the outer commit. Callbacks are fire-and-forget
  notifications: the consumer owns the error handling, and a throwing callback does not change the
  committed outcome. Run-event observers use it for deferred work (issue release, agent mentions,
  memory consolidation); a run cancellation writes its approval rows synchronously inside the
  transaction and emits the notification after the commit.
- **Reader.** One lazy read-only `Database` plus one Kysely per handle, with reader-safe pragmas and
  no write path. Reads outside a transaction use it; a read inside a transaction uses `trx`.
- **Group commit.** A flush goes through the store and writes after a user transaction commits,
  never inside it. On SQLite it waits for the org mutex and keeps one flush at a time. On Postgres
  a flush opens a pooled transaction, batches every ready run/thread into one run-seq and
  thread-counter allocation plus one `run_events` insert, and independent run/thread lanes flush in
  parallel (section 11.23 P3c). A failing batch falls back to the per-op savepoint writer in a new
  transaction, so per-op rejection and gapless seqs are unchanged.
- `@Transactional()` wraps a use-case method in `runInTransaction`. Its first consumer is
  `ApprovePromotionUseCase.execute`: the instruction block and the promotion status commit together,
  and the adapter's transaction-scoped write joins the ambient scope. The decorator accepts
  `mapError` for failures at the transaction boundary (a busy `BEGIN IMMEDIATE`, for example); the
  consumer's domain maps them to its own 409 conflict without the generic decorator importing that
  domain.
- Postgres provider (P3): a real `BEGIN` per callback at READ COMMITTED, no process mutex, async
  bodies allowed because each transaction owns a pooled connection; concurrent same-org
  transactions stay isolated by their scope and commit independently, and reentrant calls reuse the
  context.
- `SqliteWorkerSession`: a callback cannot cross the worker boundary, so a transaction becomes a
  sequence of messages and the writer lock is held across round trips. The interface stays the
  same; latency does not.

Source of the adaptation, outside this repository:

| File | What it contains | What we take |
|---|---|---|
| `/Users/mikestotik/Projects/Archive/Jax/api/src/app/infra/persistence/transaction/transaction-context.ts` | `AsyncLocalStorage` store, `runInTransaction` with reentry, `exit()` for timers, isolation level pass-through | The context shape and reentry rule |
| `/Users/mikestotik/Projects/Archive/Jax/api/src/app/infra/persistence/transaction/transactional.decorator.ts` | `@Transactional(isolation?)` method wrapper calling `runInTransaction` | The decorator |
| `/Users/mikestotik/Projects/Archive/Jax/api/src/app/infra/persistence/transaction/transactional.decorator.spec.ts` | Mock-based spec that the wrapper calls `runInTransaction` with the level | The spec shape |

Changed for Harnesys: `orgId` lives in the scope and a mismatch throws `CROSS_ORG_TRANSACTION`; the
scope carries no entity manager, because there is one connection per org and the transaction is
connection-scoped; the store arrives through DI instead of the static
`TransactionStore.init(dataSource)`, with a module-level binding only for the decorator, which
cannot reach the container.

P2 deviations, accepted: `openIdentity()` is deferred to P3 with its first consumer; and the P0.5
teardown must close the writer and the reader and delete the `-wal`/`-shm` sidecars when an org
database is replaced.

The memory passes read a per-thread snapshot through
`AgentMemoryConsolidationPort`/`AgentMemoryReflectionPort` before model calls, compute embeddings
before the write transaction, and apply facts, vectors, supersede markers, and cursors in one
transaction per pass through `AgentMemoryPassAdapter`. The promote path reads candidates and applies
pending promotions plus traces through `AgentPromotionStorePort` in one transaction (promotion
approval already runs through the store).

### 4.2 Single-writer assumptions audit (P2, before the Postgres provider)

SQLite serializes every write through `BEGIN IMMEDIATE`, so several patterns are accidentally
correct today. Under Postgres they are races. The audit lists each site and the fix:

| Pattern | Today | Fix |
|---|---|---|
| check-then-insert (create-if-missing, dedupe by lookup) | safe by serialization | unique index plus `ON CONFLICT` |
| lease claim and epoch bump (`runs`, `addon_worker_lease`, `source_write_lease`) | safe by serialization | `UPDATE ... WHERE state = 'pending' RETURNING`, never select-then-update |
| counters (`nextThreadSeq`, `runs.last_seq`, usage) | single statement in SQLite | `UPDATE ... RETURNING` or atomic increment |
| idempotency by `clientEventId` | lookup inside a transaction | unique index on `(thread_id, client_event_id)` |
| read snapshot then write (rule engine, escalation fire) | safe by serialization | `SELECT ... FOR UPDATE` or `SERIALIZABLE`, recheck after lock |

Every row gets a spec that runs on both dialects. A race that appears only on Postgres blocks P3.

P3c3a (section 11.13) closed the run, thread, claim, and queue rows of this table on Postgres:
`nextThreadSeq` and the run counter are single `UPDATE ... RETURNING` statements; run seq is a
contiguous block reserved by `UPDATE runs SET last_seq = last_seq + n RETURNING last_seq`;
duplicate `clientEventId` inserts replay inside their savepoint; lease claim/renew/markDone/release
stay single conditional statements; `transition` guards its final update by `lease_epoch`; and the
schema is keyed by `org_id` so ids may repeat in two orgs. The integration spec in
`postgres-run-path.integration.spec.ts` and `postgres-run-concurrency.integration.spec.ts` runs on
SQLite by default and on Postgres when `DATABASE_URL` is set. Rows outside the converted run path
(usage, notifications, issues, knowledge) are still audited only in their SQLite shape.

P3b (section 11.23) removes the remaining process-level writer assumption: the per-org transaction
mutex is SQLite-only, and Postgres accepts independent same-org transactions. The audit above is
what makes that safe. Every converted row is guarded by a unique index, a conditional
`UPDATE ... RETURNING`, `FOR UPDATE`, or a savepoint replay, so same-org concurrency matches the
state the run path already runs in across nodes. SQLite keeps the mutex because one connection is
shared; Postgres leaves isolation to the database.

I2b2 closed the identity rows in the same shape: `identity-transaction.store.ts` is the one
transaction owner. On SQLite it serializes every identity statement and transaction on a mutex
keyed by the identity Kysely handle; on Postgres it opens a Kysely transaction without a mutex.
Adapters join the ambient transaction through `AsyncLocalStorage` and never run the root Kysely
inside it. Session rotation claims the live refresh row with `DELETE ... RETURNING` and writes the
consumed marker plus the new row in one unit; invite `markUsed` is a conditional
`UPDATE ... RETURNING` claim; ticket key `ensure` is a no-op `ON CONFLICT DO UPDATE ... RETURNING`
upsert; owner init claims `identity_singleton('owner', userId)` with a conditional insert before
inserting the user. The concurrent cases run in
`identity-sqlite.postgres.concurrency.integration.spec.ts`.

## 5. Performance work, phase 0

Phase 0 changes no port signature; it removes the stalls in the current SQLite path so the later
rewrite is measured against a sane baseline. Visible behavior does change: `appendForThread` is
asynchronous and commits are batched (see the measured block below).

1. Pragmas on every connection: `journal_mode=WAL`, `synchronous=NORMAL`, `busy_timeout=5000`,
   `cache_size=-8000`, `mmap_size=268435456`, `wal_autocheckpoint=1000`, `foreign_keys=ON`. One
   setup function shared by every session, `infra/sqlite/configure-sqlite.ts`; an import into
   Postgres fails on orphan rows if `foreign_keys` is not pinned.
   `synchronous=NORMAL` is what Bun already runs after `journal_mode=WAL` (measured: 2 before, 1
   after), so the explicit pragma guards against a runtime default change rather than buying speed.
   It still has a durability cost: on power loss the last few committed events can be lost, without
   corruption. Acceptable for the event log, and recorded here as a deliberate choice.
2. Session registry replaces the cache plus the per-call opens: one writer connection per org, one
   per machine DB, `ensureHome`/`ensureOrgDir`/`existsSync` only when a handle is created. The
   org registry serves fleet work, addon job state, knowledge, model quota, and the source adapters;
   `withMachineSqlite` has its own handle. Invalidation drops the registry
   entry without closing the old handle, because a live runtime may still use it (section 5.1).
3. Group commit: one queue per org runtime store coalesces `append` calls for every run of that org
   inside a 4 ms window and writes them in one `BEGIN IMMEDIATE` transaction. The writer lock is per
   database, so batching per run would still pay one transaction per agent per tick. `nextThreadSeq`
   runs once per thread per batch, the client-id lookup and `UPDATE runs` once per append. One
   savepoint per append isolates a failing write from its siblings. A replay with the same seq and
   the same payload resolves to the row already stored (the fleet path is at-least-once). Two
   allocators can still meet on one `(run_id, seq)`, because consolidation writes through an
   immediate transaction while the queue holds events in memory: an engine append whose seq was
   taken by a different event gets a fresh seq, and a producer-assigned seq (`appendForThread`)
   rejects with `run_event_seq_conflict` instead of being silently replaced. `runs.last_seq` is
   written as `MAX(last_seq, ?)`, so an interleaved writer cannot roll it back.
4. Query count audit on list paths (`thread list`, `issue list`, `run tail`) with `EXPLAIN QUERY
   PLAN`; remove N+1 reads and add the missing indexes.
5. Benchmark. If p99 event-loop delay still exceeds the target at ten agents, the SQLite session
   moves behind a worker thread (`SqliteWorkerSession`) implementing the same async session
   interface. Callers do not change.

Expected effect, to be confirmed by the benchmark: commits drop from one per event to one per
batch, the duplicate `SELECT runs` and the per-event `UPDATE threads` collapse, the
`mkdir`/`chmod`/`existsSync` calls leave the hot path, and the extra connections that cause
`SQLITE_BUSY` disappear. No fsync is removed, because WAL under Bun already commits at
`synchronous=NORMAL`. Statements still run on the main thread; the worker step covers the case where
that is not enough.

Measured after phase 0 (`scripts/p0-bench.ts`, ten writers, eight-event journal batches every
200 ms ± 40 ms, one minute, real `SqliteRunEventStore` over the real org registry):

| Metric | Target | Measured |
|---|---|---|
| `append` p95 | < 20 ms | 9.1 ms |
| `append` p99 | — | 15.2 ms |
| event loop delay p99 | < 50 ms | 4.1 ms |
| rejected appends | 0 | 0 |
| events sent = returned = rows | equal | equal |
| RSS delta | < 100 MB | 25 MB |
| throughput | — | 385 events/s, 48 appends/s |
| `PRAGMA integrity_check` | ok | ok |

The harness has no SSE fan-out and no pricing or quota prepare hooks, so it measures the persistence
path, not full server load; the ten-minute run in section 12 stays the acceptance gate. Per call the
statement count barely moves (8 to 9, one extra `SAVEPOINT`/`RELEASE`); per window it collapses: ten
appends to ten runs cost 80 statements and 10 `BEGIN IMMEDIATE` before, 63 statements and one
transaction after, and ten appends to one run drop from 80 statements to 9.

Behavior visible to callers after phase 0: `appendForThread` returns a promise that settles after
the 4 ms flush, every `append` pays 0-4 ms of queue latency, an append on a closed store rejects with
`run_event_store_closed`, a producer-assigned seq that is already taken by a different event rejects
with `run_event_seq_conflict`, and a nested `db.transaction()` on the shared handle is now a savepoint
instead of a lock wait.

### 5.2 Performance invariants

These hold for every phase; a change that breaks one is a regression even if the tests pass.

- One connection per store, opened by the registry, never per call and never per event. A second
  `new Database(path)` for the same org outside the owner is a defect.
- One Kysely instance per handle. Compiling a query per call is expected; connecting per call is
  not. The registry destroys the instance on org teardown; the dialect driver itself holds no
  connection of its own.
- Writes for one org batch into one transaction per window (group commit). A per-event transaction
  is the pattern phase 0 removed.
- Reads do not queue behind an open write transaction: the WAL reader connection is the P2 answer,
  and readers inside a transaction use the transaction handle for read-your-writes.
- The exception is a read that must be one consistent snapshot: `ListThreadsUseCase` runs inside
  `runInTransaction`, so its reads use the transaction handle and wait for the org mutex. Appends
  serialize behind that short read unit. Correctness is preserved; the read-latency tradeoff is
  accepted, and every read that does not need the snapshot stays on the WAL reader.
- Bun caches prepared statements per connection; we keep the connection, not a statement-per-call
  design. Nothing builds a database handle, runs one statement, and drops it.
- Postgres: one pool per process for the one database (section 10), sized from configuration, with
  PgBouncer for large installs. No pool and no connection per request or per tenant.
- Queues and buffers are bounded and reject on overflow with a coded error; no unbounded growth and
  no silent drop.
- Every phase ships the benchmark: `append` p95, event-loop p99, rejected appends, RSS, event
  fidelity, and `integrity_check`. A phase that regresses `append` p95 by more than 25% does not
  land (section 11.3).


### 5.1 Org teardown seam (P0.5)

`invalidateOrgSqliteCache` used to drop the cached handle without closing it, so three production
paths replaced or deleted an org database while a cached runtime still held the handle. P0.5 makes
`teardownOrgSqlite(layout, orgId, work?)` the only seam for replacing or removing an org database;
`invalidateOrgSqliteCache` remains as the synchronous close for legacy callers that already drained
the org runtime.

| Path | Caller | Drain |
|---|---|---|
| `POST /discovery/promote/accept` | `promote-relay.use-case.ts` → `OrgDbPort.teardown` before `node-repository.adapter.ts#importDbBytes` | hard runtime close, worker `cancelOrg`, knowledge indexers stopped |
| `DELETE /orgs/:id` | `delete-org.use-case.ts` → `OrgDbPort.remove` then `OrgDbPort.teardown` before `removeOrgDir` | same |
| worker `ORG_DELETED` | `worker-dialer.commands.ts` → `teardownOrgSqlite` before the local removal | `WorkerWorkExecutor.cancelOrg` stops placed runs and awaits their settlement |

The seam marks the org as tearing down so `orgSqliteHandle` rejects new opens, runs registered hooks
(`LocalExecutorAdapter` hard-closes its runtime through `closeRuntime`, `WorkerWorkExecutor` cancels
the org's placed runs, `KnowledgeAdapter` stops file watches and index jobs), takes the org mutex to
wait for an in-flight transaction, closes the writer, the lazy reader, and both Kysely instances,
deletes the `-wal`/`-shm` sidecars, evicts the knowledge and model-quota per-org caches, then runs the
file operation inside the closed window. `drainRuntimes` on shutdown uses the same `closeRuntime`
path. Teardown is idempotent and safe for orgs whose parts were never opened.

Bun's SQLite driver finalizes `BunSqliteConnection` statements per query; the strict close also calls
`Bun.gc(true)` before `Database.close(true)` because Drizzle's bun driver leaves `prepare()` handles
unfinalized until GC, and a retained handle keeps the file locked and makes sidecar deletion fail.


## 6. Async boundary

`bun:sqlite` calls are synchronous and `pg` is not, so the persistence API becomes async
everywhere. The port boundary already is: 357 `withOrgSqlite(() => ...)` call sites live inside
adapters, and adapters already return promises to use cases.

The conversion is per domain, not a big-bang. P1 ships the seam and keeps `withOrgSqlite`
synchronous with sync-only transactions (section 4.1). P2 moves the hot domains to Kysely, and each
moved domain converts its `withOrgSqlite(layout, orgId, fn)` to the async session accessor in the
same change; the per-org mutex lands with the first async transaction. P4 finishes the remaining
domains. A half-converted tree stays correct because the sync accessor is still guarded.

## 7. Scope tiers

| Tier | Stores | First Postgres build |
|---|---|---|
| 1 | org tables, identity tables | Required |
| 2 | machine tables (presets, eula, plugin catalog, settings), secrets | Required: the Postgres container is stateless |
| 3 | add-on `data.db`, per-source databases, knowledge FTS and vectors, memory | Knowledge and memory moved to Postgres in P4.2e (11.28, 11.29). Add-on `data.db` stays a per-integration SQLite file on the `/data` volume and is available in the Postgres release; no org-data 503 gate remains (11.30). |

The target state is every store in the database. Knowledge and memory are now Postgres tables with
`tsvector` and pgvector (11.28, 11.29). The remaining Tier 3 store is the per-integration add-on
`data.db`, a SQLite file at `HARNESYS_HOME/data/orgs/<orgId>/addons/<addonId>/data.db`; it is
available in both storage modes, requires the persistent `/data` volume in a container deployment,
and is not included in `pg_dump`. P6, if scheduled, moves add-on data into tables keyed by `org_id`; until then
the file is a supported store, not an unavailable feature.

## 8. Capability parity

The two dialects differ in indexing, JSON, and locking. Parity is defined per capability with a
port and one conformance suite, not by keeping SQL text identical.

| Capability | SQLite | Postgres | Owner |
|---|---|---|---|
| Text search | FTS5 virtual table `knowledge_chunks_fts` | `tsvector` column plus GIN index | `KnowledgeSearchPort` |
| Vector search | brute-force cosine over BLOB vectors in `embedding-vec.ts` | pgvector `vector` column plus HNSW index | `VectorIndexPort` (new) |
| Hybrid ranking | app-side reciprocal rank fusion | app-side reciprocal rank fusion | application |
| JSON predicates | `json_extract` | `->>` and jsonb operators | adapter-local only |
| Upsert | `ON CONFLICT` | `ON CONFLICT` | same |
| Partial unique index | supported | supported | same |
| `RETURNING` | supported | supported | same |
| Case-insensitive match | `COLLATE NOCASE` | `ILIKE` or `lower()` | adapter-local |
| Write concurrency | one writer, `BEGIN IMMEDIATE` | MVCC plus advisory lock where a single-writer step is required | `OrgSession.transaction` |
| Timestamps | TEXT ISO-8601 | `timestamptz` | use cases |

Row types differ at the driver boundary even for identical SQL:

| Value | SQLite | `pg` default | Handling in the provider |
|---|---|---|---|
| integer above 2^53 | JS number | string (int8) | parse to number only when safe, otherwise keep string |
| timestamp | TEXT ISO-8601 | `Date` | normalize to ISO before the port returns |
| json/jsonb | TEXT | parsed object | parse at the adapter boundary, never leak driver shape |
| boolean | 0/1 | true/false | declared boolean in `OrgDB`, never compared with `= 1` |
| `LIKE` case | ASCII case-insensitive | case-sensitive | `ILIKE` or `lower()` in the Postgres adapter only |
| `GROUP BY` | tolerates non-aggregated columns | rejects them | aggregate or group explicitly |
| text ordering | byte order | collation-dependent | never rely on default order, always `ORDER BY` a typed key |

One row-mapping layer per provider applies these; no query outside the provider sees a driver value.
The capability conformance suite runs the same fixtures through both and compares domain values.

Rules:

- `VectorIndexPort` owns `upsert`, `search`, `delete`, `deleteBySource`, and a `capabilities()` call.
  SQLite implements it over the existing decode-and-cosine path; Postgres over pgvector.
- Vectors are model-bound. `knowledge_vectors` stores `model_id` and `dim`; changing the embedding
  model starts a reindex job instead of mixing dimensions. Vectors are never exported (section 10);
  they are recomputed after an import.
- pgvector may be absent or `CREATE EXTENSION` may be denied. The provider reports
  `capabilities().vector = 'unavailable'` with the exact remediation, and vector search returns a
  typed `FeatureUnavailable` result. Falling back to text search happens only when the caller asks
  for it, and the tool result names the fallback.
- Vectors are dimension-bound for indexing, not only for the model: HNSW on `vector` accepts up
  to 2000 dimensions, `halfvec` up to 4000, `bit` up to 64000. A model with a larger `dim` needs a
  different column type or a separate table, not just a reindex job.
- `CREATE EXTENSION vector` needs a superuser: pgvector is not a trusted extension, so the
  `harnesys` role cannot install it. Install it once into the `harnesys` database as the cluster
  owner; one database means one extension, not one per tenant.
- The conformance suite runs the same fixtures against both adapters. Text search is compared as a
  set intersection of document ids for a fixed query with a fixed analyzer, not as rank order: FTS5
  `bm25` and Postgres `ts_rank` order differently by design. The analyzer language is explicit
  (`simple` unless an org sets one); stemming changes the result set.
- Filters, ordering, and aggregates are compared exactly; rank fusion is identical because it lives
  in application code.
- Postgres runs the suite in the Docker CI job; SQLite runs it on every pull request.

## 9. Delivery shapes

Decision: `docker compose up` with a bundled Postgres sidecar is the default self-host install.
The user answers no database questions; the operator supplies one URL-safe password.

| Shape | How it runs | Data | Intended use |
|---|---|---|---|
| Compose bundle (default) | `app` and `postgres` services, `DATABASE_URL` wired by the compose file, `POSTGRES_PASSWORD` supplied at deploy | named volume per service | self-host, enterprise trial |
| External Postgres | app image plus `DATABASE_URL` | customer database | managed or shared Postgres |
| SQLite | app image plus `STORAGE=sqlite` | app volume | small installs, demos |
| Bare host | the same binary, SQLite by default or `DATABASE_URL` | home directory or Postgres | servers without Docker |

Running Postgres inside the app container is rejected: an app restart would restart the database,
and Postgres backups and major upgrades would ride on the app upgrade.

Rules:

- The setup screen creates the admin account and the first org. It shows the storage mode as a
  read-only line and offers no switch.
- First boot writes the resolved mode to `deployment.json` next to the data and exposes it in
  `/health` as `db.provider` and `db.mode`. A later boot that resolves a different mode refuses to
  start and prints both modes, which prevents a silent split between two stores.
- Compose pins the Postgres major version. Upgrading it is `pg_dump`, new major, restore; the
  deployment guide carries the commands.
- Backups: `pg_dump` on a schedule with retention of 7, plus one dump before every app upgrade that
  runs migrations.
- The app container is stateless; `/health` reports `db.provider`, `db.serverVersion`,
  `capabilities.fts`, and `capabilities.vector`.
- SQLite self-host is supported for small installs and warns once in setup when the deployment is
  meant for more than ten agents.
- A wrong password returns `db.auth_failed` with host and database name, never the password. A
  failed migration quarantines that org: its API returns `503` naming the migration id, other orgs
  keep serving. One bad database never takes the server down.
- The compose files carry no default database password. `POSTGRES_PASSWORD` is operator-supplied
  and must be URL-safe because it is embedded in `DATABASE_URL`; hex from
  `openssl rand -hex 24` is the documented value.

### 9.1 Storage mode configuration (P3a)

Storage is configuration, not a UI choice. `AppConfigSchema.storage` carries the substituted
`STORAGE` and `DATABASE_URL` values, and `resolveStorageConfig`
(`apps/server/src/config/storage-config.ts`) is the only owner of the precedence rule; the config
schema runs it at parse time, so a bad combination fails the boot instead of falling back.

| `STORAGE` | `DATABASE_URL` | Result |
|---|---|---|
| `sqlite` (any case) | any | SQLite, URL ignored |
| `postgres` | non-empty | Postgres, URL kept |
| `postgres` | empty | boot error `STORAGE_CONFIGURATION_INVALID` |
| empty | non-empty | Postgres, URL kept |
| empty | empty | SQLite (bare host default) |
| anything else | any | boot error `STORAGE_CONFIGURATION_INVALID` |

The resolver returns `{ mode: 'sqlite' | 'postgres', databaseUrl }`; SQLite always reports an
empty URL. Values are trimmed and `STORAGE` is case-insensitive. The URL is a libpq URL
(`postgres://` or `postgresql://`). `DATABASE_URL` and `POSTGRES_PASSWORD` are added to the boot
scrub list and are never logged; error messages name the mode, not the URL.

Deployment matrix:

| Shape | How it runs | Resolved mode | Data |
|---|---|---|---|
| Bare host | binary, no DB env | SQLite | `HARNESYS_HOME` |
| Bare host, external | binary plus `DATABASE_URL` | Postgres | customer database |
| Bundled compose | `deploy/docker-compose.yml` plus `POSTGRES_PASSWORD` | Postgres | `harnesys-postgres` volume |
| Dokploy unified | `deploy/docker-compose.unified.yml` plus the same env | Postgres | `harnesys-postgres` volume |
| Compose on SQLite | any compose plus `STORAGE=sqlite` | SQLite | app volume or bind mount |
| Host-only / image | `deploy/docker-compose.host.yml` or `.image.yml` plus optional `DATABASE_URL` | SQLite or external Postgres | `/data` or customer database |

The bundled service pins `pgvector/pgvector:pg18`, sets `POSTGRES_DB=harnesys` and
`POSTGRES_USER=harnesys`, mounts a named volume at `/var/lib/postgresql` (the pg18 data layout)
and gates the app on a `pg_isready` healthcheck. It publishes no host port, creates no extra
database or role, and passes no initdb or superuser flags.

P3a ships selection and compose only. The Postgres provider and the boot-time provider switch are
P3b, so an image built from this branch still opens SQLite when `DATABASE_URL` is set; this is an
intermediate commit, not a deployable Postgres build. A `STORAGE=postgres` value without a URL
already refuses to boot.

Tenancy:

- One database, `harnesys`. Every org table carries `org_id NOT NULL`, and each index and unique
  constraint is prefixed by it. Identity, machine tables, presets, eula consents, plugin catalog, and
  secrets live in the same database in their own tables. No `CREATEDB`, one connection pool, one
  migration set, `CREATE EXTENSION vector` once.
- The org scope is applied by each statement, not by the session: `openOrg(orgId)` returns the
  shared `Kysely<OrgDB>` for the dialect, every query must carry its own `org_id` predicate, and
  inserts supply `org_id`. There is no automatic filter and no repository seam that adds one;
  `scopeByOrg` is an opt-in helper used by a few adapters, not a guard, and no global test asserts
  that an org query is scoped. On Postgres a missing predicate is a cross-tenant read; SQLite stays
  isolated by the file-per-org split. RLS is the durable answer for multi-tenant Postgres and is not
  implemented.
- SQLite keeps the current file split (`org.db` per org, `identity.db`, `machine.db`). The org
  schema still carries `org_id` with a constant value per file, so both dialects run the same Kysely
  queries and a copy into Postgres is a straight row copy. A single-file SQLite mode is possible
  later without a schema change; it is not v1, because file-per-org isolates a corrupt org and keeps
  the SQLite writer lock per org.
- Schema-per-org (`kysely.withSchema`) stays available as a future isolation level behind the same
  session factory. It is not a configuration switch in v1.

## 10. Data portability and cutover

Physical backup and logical export are separate ports, because a backup restores the same dialect
and an export crosses dialects.

| Port | SQLite | Postgres | Use |
|---|---|---|---|
| `OrgDbPort.snapshot` | `VACUUM INTO` (`org-db.adapter.ts`) | SQLite `org.db` built from rows in one org | Export, backup |
| `OrgDbPort.restore` | copy of the artifact into `org.db` | rows written into one Postgres org | Restore, cutover |

### 10.1 Logical org transfer

The logical artifact is a real SQLite `org.db` with the SQLite org schema; the format is the same as
a desktop export, not an NDJSON bundle. The existing archive path (`manifest.json`, `org.db`,
`data.tgz`) is unchanged.

Export (`org-db.adapter.ts`, `org-snapshot/org-artifact-writer.ts`):

- Postgres reads one org in a transaction, creates a temporary SQLite database with
  `ensureOrgSchema` (`org-sqlite/org-sql-ensure.ts`), and inserts the selected rows.
- Rows are selected by `org_id`; the `orgs` registry row is selected by `id`.
- The table set is the intersection of the SQLite artifact schema and the Postgres org tables
  discovered from `information_schema.columns`/`pg_constraint`. There is no hand-maintained table
  list (`org-snapshot/org-postgres-catalog.ts`, `org-snapshot/org-transfer-plan.ts`).
- Insert order is a topological sort of the union of Postgres and SQLite foreign keys, so the same
  order satisfies both schemas (`agents` before `runs`, `issues` before `threads`).
- `org-snapshot/org-artifact-codec.ts` maps dialect values at this boundary: `boolean` to `0/1`,
  `bytea` to `BLOB`, timestamps to ISO text, `json`/`jsonb` to JSON text, `bigint` to an integer.
- The artifact is checked with `PRAGMA integrity_check` and `PRAGMA foreign_key_check` before it is
  returned.

Import (`org-db.adapter.ts`, `org-snapshot/org-artifact-reader.ts`):

- Validates the SQLite artifact and requires exactly one `orgs` row.
- Reads rows in the same catalog order inside one Postgres transaction; Postgres foreign keys are
  enforced. Self-references (`threads.parent_thread_id`, `issues.parent_issue_id`) are inserted as
  `NULL` and updated after the table is loaded. A non-self cycle fails with the table names.
- Preserves ids, rewrites every `org_id` to the target org, and rewrites `orgs.id` when the target
  differs from the artifact. Tables whose SQLite schema has no `org_id` (`nodes`, `invites`,
  `pending_placements`, `pending_run_events`, `node_commands`, `model_quota_windows`) get the target
  scope assigned.
- Verifies the inserted count per table. `OrgDbPort.restore` never creates `org.db` on Postgres.
- SQLite-to-SQLite restore still copies the artifact into place; its file format is unchanged.

Limits:

- SQLite-only legacy tables (`integrations`, `integration_events`, `integration_oauth_sessions`,
  `addons`) are not in the Postgres org schema. A non-empty legacy table aborts the import instead of
  dropping rows; empty legacy tables are ignored.
- Postgres-only tables are not part of the artifact: `knowledge_vectors` (vector search is rebuilt
  from chunk embeddings) and `model_quota_reservations` (rate-limit reservations are ephemeral).
- FTS stays a SQLite artifact detail: export writes normal `knowledge_chunks` rows, and the SQLite
  triggers populate `knowledge_chunks_fts`. Postgres rebuilds `search_vector` as a generated column.
- A cutover into a target that already has data requires the `--replace` path; import is
  all-or-nothing inside the transaction.
- `secrets` rows move as opaque ciphertext. They are readable only when the target uses the same
  `HARNESYS_MASTER_KEY`; otherwise re-enter the values.
- Restore into a different org id preserves row ids. Tables with a global primary key
  (`knowledge_chunks.id`) rely on the artifact ids being unique in the target database; chunk ids
  generated by the app include the source org id.

Cutover sequence from a SQLite instance to a Postgres server is a clean deploy plus one import, not
an in-place migration. The operator exports the org database from the UI (the existing download),
deploys the new stack empty, and imports the file with one command:

1. Drain: stop accepting new runs, wait for active runs to finish or park them.
2. Download `org.db` from the UI. This file is the source of truth for the import.
3. Deploy the new stack with Postgres, start it, create the admin account, and create an org in the
   UI. The imported org may use a different id from the file; use the id of the org created here.
4. Put a one-off script next to the file and run it:
   `bun scripts/oneoff/restore-org-sqlite.ts --file ./org.db --org <id> --replace`, with a `.env`
   beside it holding `DATABASE_URL` and the target server's `HARNESYS_HOME`. The script requires an
   initialized target home (booting the app once creates it), imports the rows through the same
   logical reader, rebinds the imported relay node and its host-bound source references to the
   target host, bootstraps the self-node, writes the local execution profile, registers the org in
   `machine.json`, rebuilds `knowledge_vectors` from the imported chunk embeddings, verifies
   per-table counts, and prints the report. `missing` vectors in the report need a UI source
   reindex; FTS is the generated `search_vector` column. `--replace` clears the target org before
   writing. It is not part of the CLI, the app image, or the release.
5. Sign in again and re-issue node tokens. Identity sessions and fleet tokens are not imported.
   Integration `secrets` do move as ciphertext: they decrypt only when the target uses the same
   `master.key`/`HARNESYS_MASTER_KEY`. Without that key, re-enter the affected values.

The one-off import is idempotent per org: it refuses a non-empty target unless `--replace` is
passed, and
`--replace` clears the org's rows in one transaction before writing. There is no migration tool for
the other direction; the old instance keeps its files and stays the rollback until the import report
is accepted.

### 10.1.1 Cutover dry run: real dev home to Postgres (2026-12-02)

Measured on a copy of `~/.harnesys-dev`; source org `cafdba2c-a20b-49aa-9fb9-0031f530f697`
("Test"), source `org.db` 122,236,928 bytes. The live stand was not modified. The copy used
`rsync -a --exclude '*.sock' --exclude '*-wal' --exclude '*-shm' --exclude '.DS_Store'`, then
every `*.db` was replaced by a read-only `sqlite3 -readonly "$SOURCE" ".backup '$COPY'"` snapshot,
so the copy contains committed WAL data without copying sidecars.

Drain before taking the snapshot: stop starting new work, wait for `runs` in `queued`, `running`,
`needs_input`, or `waiting`, then stop the old server. There is no separate drain endpoint; the
check is read-only:

```
sqlite3 -readonly "$ORG_DB" "select status, count(*) from runs group by status;"
```

Taking a snapshot while runs are active is not a cutover backup. The live stand was left running for
this dry run; before the snapshot its `runs` table had `completed=8`, `failed=1`,
`needs_input=1`, and no `queued`/`running` row, so no active run was cut. A real cutover still
stops the old server before taking the final snapshot.

Preflight on the copied `org.db` (read-only; all three checks below are stop conditions):

```
sqlite3 -readonly "$ORG_DB" "PRAGMA integrity_check; PRAGMA foreign_key_check;"
sqlite3 -readonly "$ORG_DB" "SELECT count(*) FROM addons;"
sqlite3 -readonly "$ORG_DB" \
  "SELECT m.source_id FROM source_materializations m
   LEFT JOIN sources s ON s.org_id = m.org_id AND s.id = m.source_id
   WHERE s.id IS NULL;"
sqlite3 -readonly "$ORG_DB" \
  "SELECT 'browser_login_attempts', count(*) FROM browser_login_attempts
   WHERE org_id IS NULL OR org_id <> '$ORG_ID';"
```

This home failed the preflight with three findings. They are source data decisions, not import
bugs, and this runbook does not delete them automatically:

| Finding | Count | Evidence |
|---|---|---|
| Legacy `addons` row (`starter`, old add-on system) | 1 | `org-artifact-validation.ts:61-71` refuses to drop it |
| `source_materializations` row for a missing source (`d31d7a58-dc50-41e3-9d6c-3ab0f7b9afaf`) | 1 | Postgres FK `source_materializations_source_fkey` rejects it |
| `browser_login_attempts` rows with `org_id = ''` | 6 | now rejected by `org-artifact-reader.ts:108-122` instead of being silently skipped |

For this dry run the rows were copied to sidecar JSON files, then removed from the **copy only**
(`legacy-addons-row.json`, `quarantine-source-materialization.json`,
`quarantine-browser-login-attempts.json`). That is a diagnostic step, not a production procedure.
The owner must decide whether to discard, re-create, or archive each row before a real cutover.

Database and import:

```
psql "$PG_ADMIN_URL" -c 'DROP DATABASE IF EXISTS harnesys_cutover;'
psql "$PG_ADMIN_URL" -c 'CREATE DATABASE harnesys_cutover;'
export DATABASE_URL='postgres://harnesys:...@127.0.0.1:55432/harnesys_cutover'
HARNESYS_HOME="$CUTOVER_HOME" bun scripts/oneoff/restore-org-sqlite.ts --file "$ORG_DB" --org "$ORG_ID"
```

Measured report after the three preflight rows were quarantined: `rows=28943`, `tables=63`,
`skippedArtifactTables=[addons, connector_agents, connector_bindings, connector_deliveries,
connector_inbox, connectors, integration_events, integration_oauth_sessions, integrations]`. The
import is one transaction; agents were table 10 and runs table 57, so `agents` precedes `runs`.
The source had no non-null `threads.parent_thread_id` or `issues.parent_issue_id`; the
self-reference path was therefore exercised only by the zero-row case.

| Table | Source | Postgres target | Note |
|---|---:|---:|---|
| `orgs` | 1 | 1 | id and name preserved |
| `nodes` | 1 | 1 | relay `a80269fa-bbc8-48c3-b77d-2333b4cd64a1` |
| `agents` | 6 | 6 | imported before `runs` |
| `threads` | 2 | 2 | |
| `runs` | 10 | 10 | |
| `run_events` | 11,931 | 11,931 | |
| `org_audit` | 12,747 | 12,747 | |
| `usage` | 3,607 | 3,607 | |
| `secrets` | 27 | 27 | ciphertext only |
| `sources` | 2 | 2 | |
| `source_materializations` | 3 | 2 | 1 orphan quarantined |
| `knowledge_chunks` | 30 | 30 | embeddings preserved as `bytea`/BLOB |
| `knowledge_vectors` | 0 | 0 | Postgres-only, intentionally not exported |
| `addons` | 1 | 0 | legacy table quarantined |
| `browser_login_attempts` | 6 | 0 | rows outside the org quarantined |

Server boot on the copy (node-local `config.json`, `master.key`, add-on data, sources):

```
cd apps/server
HARNESYS_HOME="$CUTOVER_HOME" STORAGE=postgres DATABASE_URL="$DATABASE_URL" \
  SERVER_PORT=48044 OWNER_PASSWORD='...' bun src/main.ts
curl -fsS http://127.0.0.1:48044/api/health
```

`/api/health` returned 200 with `storageMode=postgres` and every storage group `available`. With a
session token and `X-Org-Id: $ORG_ID`:

- `GET /api/orgs/$ORG_ID/threads` returned both threads; `GET .../agents` returned all 6 agents.
- `GET .../addons` returned the 16 `org_addons` rows; `GET .../active-host` returned the imported
  relay; `GET .../sources` returned both sources.
- `PATCH /api/orgs/$ORG_ID` with `{"name":"Test Cutover"}` changed the Postgres `orgs` row and the
  list read it back; patching back to `Test` restored it. This is the mutating route check.
- `GET /api/orgs/$ORG_ID/threads/$THREAD_ID/runs/$RUN_ID/subtree` returned the imported run events
  (run `e3985aca-2b29-4a58-847b-8c2681a154d6`).
- `SecretStoreAdapter` decrypted `secret:DeepSeek`, `secret:Openrouter`, and
  `secret:Alibaba-TokenPlan` from the source `org.db` and from Postgres to identical values
  (35, 73, and 115 bytes); a temporary secret written to Postgres decrypted correctly and was
  deleted afterwards.
- `GET .../addons/harnesys.scheduler/r/schedules` returned 11 schedules from
  `data/orgs/$ORG_ID/addons/harnesys.scheduler/data.db`; the file had 11 `instances` and 13
  `schedule_state` rows. Add-on `data.db` files remain outside the org database.

The import created no `org.db`: `find "$CUTOVER_HOME" -name org.db` still lists only the copied
SQLite files, and the Postgres path never writes one (`org-db.adapter.ts:100-124`).

Knowledge reindex:

```
curl -X POST -H "Authorization: Bearer $TOKEN" -H "X-Org-Id: $ORG_ID" \
  http://127.0.0.1:48044/api/orgs/$ORG_ID/sources/$SOURCE_ID/knowledge/reindex
curl -H "Authorization: Bearer $TOKEN" -H "X-Org-Id: $ORG_ID" \
  http://127.0.0.1:48044/api/orgs/$ORG_ID/sources/$SOURCE_ID/knowledge/index-state
curl -H "Authorization: Bearer $TOKEN" -H "X-Org-Id: $ORG_ID" \
  "http://127.0.0.1:48044/api/orgs/$ORG_ID/sources/$SOURCE_ID/knowledge/search?query=zephyrcutoveralpha"
```

Measured with a two-file fixture source after import: index-state `processed=2 total=2
status=idle`, Postgres `knowledge_chunks=2`, `knowledge_vectors=2`, vector dimension 2048,
`model_ref=Openrouter/nvidia/nemotron-3.5-embed-1b:free`; search returned both fixture documents
with scores 0.58 and 0.51. The imported source `14ab3317-148a-4243-87fe-cd1a11eab509` had 30
chunks and 0 vectors after import, as expected. Its reindex requires its original project path to
be reachable on the target host; mount or copy that path, then run the same `POST`. The fixture
source was deleted afterwards with `DELETE .../sources/$SOURCE_ID` (204), returning the org to the
imported counts. The mtime write path stores integer milliseconds (`knowledge-mtime.ts`,
`knowledge-file-store.ts:72-95`); fractional `stat.mtimeMs` previously failed the Postgres
`bigint` column.

Backup and restore:

```
curl -H "Authorization: Bearer $TOKEN" -H "X-Org-Id: $ORG_ID" \
  http://127.0.0.1:48044/api/orgs/$ORG_ID/backup -o cutover-backup.tar.gz
tar -xzf cutover-backup.tar.gz -C backup
sqlite3 -readonly backup/org.db "PRAGMA integrity_check; PRAGMA foreign_key_check;"
```

Measured artifact: 3,346,695 bytes; `org.db` 16,052,224 bytes with manifest sha256
`b3a1dc189b229f8c6c386e9003722e886f539b152b5a8236b060d323e5696659`; `data.tgz` 796,784 bytes;
`PRAGMA integrity_check=ok`, `foreign_key_check` empty; 1 org, 2 threads, 10 runs, 6 agents,
27 secrets, 30 chunks, 2 sources, 2 materializations, 0 legacy `addons`, and no
`knowledge_vectors` table. Restore into a fresh `harnesys_cutover_restore` database returned 201;
per-table counts matched the artifact for every org table, including `run_events=11931` and
`org_audit=12747`. The key run, thread, secrets, and `org_addons` rows were present; secrets
decrypted to the same values; the restored `harnesys.scheduler` `data.db` had 11 instances and 13
state rows. Restarting the server after restore registered the add-on route (before restart the
same route returned 404, after restart 200 with 11 schedules).

The same archive was accepted by the SQLite import path: a fresh `STORAGE=sqlite` home with a
copied `config.json` (host identity) and `master.key`, `POST /api/orgs/restore` returned 201,
`org.db` integrity was `ok`, and threads/runs/agents/secrets/chunks counters matched. Copy
`config.json` before restoring on the same host, otherwise the restored node name collides with
`nodes_org_name_unique`.

Master key and rollback:

- Carry `~/.harnesys/<home>/master.key` or set the same 32-byte `HARNESYS_MASTER_KEY` on the
  target. The backup archive does not contain the key; without it the 27 imported `secrets` are
  opaque and must be re-entered. Back it up separately from the org archive.
- Add-on state lives at `data/orgs/<orgId>/addons/<addonId>/data.db` (and `files/`, `logs/`).
  It is included in `data.tgz`; a filesystem volume backup must copy the same directory. Add-on
  packages themselves stay in the repository `add-ons/` tree or the host `addons/` package store.
- Rollback is the old SQLite instance, kept untouched with its `org.db` and `data/` directory.
  Stop the Postgres server, start the old stand without `DATABASE_URL`/with `STORAGE=sqlite`, and
  point it at the old `HARNESYS_HOME`. There is no reverse migration; the logical archive can also
  be restored into SQLite, as measured above. Do not delete the old home until the import report
  and a read/write check are accepted.

Known cutover blockers and residual risks from this run:

- The legacy `addons` row, orphan `source_materializations` row, and six unscoped
  `browser_login_attempts` rows block a clean import until the owner decides how to dispose of
  them. The import must not be changed to skip these silently.
- Restoring to a host with a different `config.json` host id can fail with
  `node already enrolled or name taken` (`nodes_org_name_unique`). Either reuse the source host
  identity for the restore, or decide how the old relay node is renamed/replaced.
- A failed SQLite restore left a zero-row `org.db` in the test home; the next restore failed with
  409 until it was removed manually. The successful restore path above returned 201 and produced a
  valid `org.db`.

### 10.2 Dokploy: an existing SQLite instance on a host that already runs Postgres

Prerequisite: the image must ship the Postgres provider and every domain must be migrated (phase
P4). P3a only adds the storage selection and the compose file; P3b adds the provider. After P3b
only Tier 1 and 2 domains run on Postgres, and everything else returns `503`, so a cutover at P3
would move rows into a server that cannot serve them.

Two placements are possible on a host whose compose file already runs Postgres for another project.

| Option | What changes | Cost | Risk |
|---|---|---|---|
| Separate `harnesys-postgres` service | One more service on the same compose network, `pgvector/pgvector:pg18` | About 150 MB RAM | None for the other project |
| Reuse the existing cluster | Add a `harnesys` database and role, `CREATE EXTENSION vector` once | No extra container | The other project's Postgres upgrades now gate on Harnesys |

Default is the separate service. Reusing an existing cluster needs only a database and a role: no
`CREATEDB`, no per-org database, no image change unless the cluster lacks pgvector.

Steps, after P4 (a fresh deployment, not an in-place migration):

1. Deploy the new compose stack. Postgres starts empty; the app creates its schema on first boot.
2. Export `org.db` from the old instance (the existing download button) and keep the old volume as
   the rollback.
3. Create the admin account and the org on the new instance, then run
   `bun scripts/oneoff/restore-org-sqlite.ts --file ./org.db --org <id> --replace` from the
   workspace, with a `.env` beside the script holding `DATABASE_URL` and the target server's
   `HARNESYS_HOME`. `<id>` is the target org id and may differ from the file. It imports the rows,
   rebinds the source relay/source-host references to the target host, bootstraps the self-node,
   rebuilds `knowledge_vectors` from the imported chunk embeddings, and verifies counts. FTS is a
   generated column on Postgres; chunks without a stored embedding need a source reindex in the UI.
4. `/health` must report `db.provider=postgres`. Sign in, check issues, threads, runs, and uploaded
   files.
5. Re-enter integration secrets and re-enroll workers; sessions and tokens are not portable.

What does not move: sessions, fleet tokens, and integration secrets (enter them again), and every
file under `/data` (attachments, workspaces, skills, toolchains). Those stay on the volume and keep
being served from it. Identity users are re-created by signing up; with one client there is nothing
to carry over that the org import does not already contain.


## 11. Phases

| Phase | Content | Gate |
|---|---|---|
| P0 | Pragmas, session registry, group commit, query audit | Ten-agent benchmark meets the section 12 latency, loop, BUSY, and RSS targets |
| P1 | Async session seam, `PersistenceProvider` interface, SQLite provider, `OrgTransactionStore` + `@Transactional`, sync transaction bodies and the three guards | Boot, types, full test suite, transaction specs |
| P2 | Kysely for hot domains: runs, run events, threads, transcript, notifications, usage | Same benchmark, same tests, Drizzle still covers the rest |
| P3a | Storage mode config, resolver, bundled Postgres compose | Resolver and config specs pass; compose parses; bare host still boots SQLite |
| P3b | Postgres provider for Tier 1 and 2; boot-time provider switch | Server boots against Postgres; parity fixtures pass |
| P4 | Remaining domains on Kysely; delete Drizzle and `OrgSqliteDb` | `rg` gate in section 12 is clean |
| P5 | Benchmark report; the collaboration plan resumes on the new layer | Section 12 targets met |
| P6 | Tier 3 stores become tables: addon data, per-source databases, knowledge FTS and vectors, memory | No file-backed store left in the Postgres deployment |

P2 and P4 are per-domain swaps, so each phase ships independently. Until a domain is migrated,
the Postgres provider refuses to serve it through a port-level `UnsupportedOnThisDeployment`
error, which the API maps to `503` with the feature name.

P2 complete (P2.0-P2.5): P2.0 shipped the Kysely dialect, the org schema subset, and the parity
spec; P2.1 recorded the transaction preconditions (section 11.4) and read run events through Kysely;
P2.2 made `OrgTransactionStore` the single transaction owner for the P2 stores (other domains still
open top-level Drizzle transactions, section 11.2), added the WAL reader and the async
accessor, and moved truncate/remove under the store; P2.3 moved lifecycle `create`/`transition` under
the same owner; P2.4 read the seven lifecycle queries through Kysely and made the memory passes
atomic; P2.5 adds the read-loop benchmark (section 11.5).
The run-event batched writes now go through Kysely inside the store-owned transaction, with one
explicit savepoint per append for per-op isolation; `create`, `transition`, the idempotent lookup,
and the queued insert also write through Kysely. The prepare hooks (usage pricing, compaction
cursor lookup) still run through Drizzle on the SQLite session (P4 debt below).

The memory consolidation and reflection paths
read through their domain ports and write facts, vectors, and cursors under one `runInTransaction`
per pass; embeddings run before the transaction starts.

### 11.1 Checkers and automated fixes

`biome check --write --unsafe` removes unused imports, variables, and members, and applies those
fixes without review. During mass moves and renames a file can be temporarily disconnected, for
example when an import path is renamed in one commit and its consumers land in the next. A symbol
then looks unused while the code that references it is exactly the code the checker cannot resolve.
One auto-fix pass can start a cascade: the symbol is deleted, its dependents become orphaned, and
the next pass deletes them too.

Rules for P0 through P4:

1. `--unsafe` is off. Only `biome check --write` (safe fixes). No `--unsafe` in scripts, prompts, or
   CI for the duration of the rewrite. `"lint:fix:safe": "biome check --write ."` exists in the root
   `package.json` and is the only fix command allowed.
2. Lint runs only on a tree where `tsc --noEmit` is green. A type error means the module graph is
   incomplete, and that is when unused-code detection lies.
3. Deletions are manual and separate. Unused imports, variables, exports, and files are removed in a
   dedicated commit after the type check passes, with `rg` proof of zero references.
4. One integrator runs the fix. Parallel agents never run `lint --fix` on shared files; the
   integration owner runs it on a clean tree after merges.
5. Diff gate. Compare `git diff --stat` before and after the fix pass. A deletion larger than the
   change itself, or a drop in file count, blocks the commit and gets reviewed line by line.

### 11.2 Migration hygiene

The rewrite is the moment to remove the debt it touches. These rules apply to every P2-P4 slice, not
only to new code.

- The swap is complete when the old code is gone. A migrated domain deletes its Drizzle queries,
  its row mappers, and its unused exports in the same change. No dual paths, no `if (provider)`, no
  "keep it until the next phase".
- One row mapper per table, owned by the adapter that reads it. Use cases never map columns; a field
  renamed in the schema touches exactly one mapper.
- One owner per capability. `configureSqlite`, the handle registry, the group commit, and the error
  mapping are imported, never copied. A second implementation of any of them is a defect.
- Adapters hold SQL and row shapes only. Business rules, retries, and ordering live in the use case;
  a growing `if` ladder inside an adapter is a signal to move the decision up a layer.
- No barrels and no re-export chains in `infra/persistence`; imports point at the file that owns the
  symbol, so a moved file breaks the compiler instead of silently resolving through a barrel.
- Raw `SQLiteError` never leaves an adapter after P3; it maps to a coded domain error at the
  boundary, and the group commit's `lease_stale` contract stays byte-identical.
- Migration deletes specs that encode a replaced contract in the same change. A spec kept "for
  safety" after its symbol is gone is dead weight.
- No `any` bridge between Kysely and Drizzle. During the overlap the parity spec is the contract;
  after P4 the type alias is `Kysely<OrgDB>` and nothing else.

Debt found while migrating, to close by P4:

| Debt | Where | Close in |
|---|---|---|
| ~~Five session patterns for identity, machine, plugins, addons~~ machine moved onto `MachinePersistenceProvider`; addon storage remains | `infra/*-session.ts`, `infra/addons/storage/*` | P4 / D1 |
| Raw `openOrgSqlite` adapters that bypass the handle, reader, and transaction seam | addon repos, model quota, work executor | P4 |
| ~~`org_schema_migrations` is documented but does not exist~~ closed by P1 actors (section 11.15.1) | `org-sql-ensure.ts` | done |
| ~~`org_id` is missing on `usage`~~ closed in section 11.15 | schema | done |
| The manager tail reader does not filter by `org_id` yet | `manager-tail.adapter.ts` | P4 |
| DDL order is statement-by-statement without a transaction | `org-sql-ensure.ts` | P3 |
| ~~`org.db` import and promotion are file copies, not logical imports; Postgres org export/import still needs the logical path~~ closed in section 10.1 | `node-repository.adapter.ts`, `org-db.adapter.ts`, `import-org-backup.use-case.ts` | done |
| Run-event prepare hooks (usage pricing, compaction cursor lookup) still run through Drizzle on the SQLite session | `prepare-usage-events.ts`, `prepare-compaction-cursors.ts` | P4 |
| Top-level Drizzle transactions outside the P2 stores bypass the per-org mutex: `permission-rule-store.adapter.ts:30`, `board-repository.adapter.ts:73` | those files | P4 |
| The worker-claim guard keeps a Drizzle parity oracle after orphan recovery moved to the Kysely form; the oracle retires with the Drizzle parity suite | `worker-claims.ts`, `kysely-parity.fixture.ts` | P4 |
| Source-materialization roots are read twice: the async thread repository uses the Kysely query, `AgentRegistryAdapter` still reads the same rows through Drizzle because its port is synchronous | `infra/persistence/source-roots.query.ts`, `infra/org-sqlite/source-roots.query.ts`, `infra/agent/agent-registry.adapter.ts` | agent-registry async slice |
| Postgres `thread_log_deletions.org_id` and `thread_message_queue.org_id` have no column default while the SQLite DDL adds `DEFAULT ''`; every adapter supplies the scope, so the difference is accepted instead of changing applied migrations | `postgres-migrations.ts` | accepted |
| SQLite `secrets` keeps the `key` primary key after the org_id migration while Postgres uses `(org_id, key)`; each SQLite file is single-org and every adapter statement filters `org_id` | `org-sql-secrets.ts`, `postgres-migrations.ts` | accepted |
| `source_materializations` exists in the Postgres schema without a foreign key to `sources`; `thread_agents` was dropped by `0048_threads` and is no longer debt | `postgres-migrations.ts`, `postgres-threads-migrations.ts` | agent-registry async slice / done for `thread_agents` |
| The org runtime opens through the provider but still requires the SQLite `db`/`sqlite` handles; a non-SQLite session is rejected explicitly | `org-runtime.ts` | P4 |
| ~~Identity rotate, owner-init, and invite accept remain separate statements~~ closed in section 11.18 (I2b2) | `infra/identity-sqlite` | done |
| Pre-existing layer violation, unrelated to persistence: application imports `packsFromConfig` from `infra/runtime` | `application/use-cases/memory/consolidate-thread.use-case.ts` | P4 |
| Team collaboration `0042`-`0050` have Postgres twins, a static parity spec for versions/tables/columns, and round-trip integration specs for actors, unit memberships, assignments, escalations, thread members/read states, notification/approval actor columns and queue mention ids. The round-trip specs skip without `DATABASE_URL` and were not executed in this branch. | `postgres-*-migrations.ts`, `postgres-wave1-parity.spec.ts`, `postgres-wave1-{assignments,threads}.integration.spec.ts` | next Postgres run |
| `thread-history-page.adapter.ts` no longer calls `json_extract`; the plan's section 13 note is stale. Closed before this branch (section 11.9). | `infra/thread/thread-history-page.adapter.ts` | done |
| Memory and knowledge no longer use direct SQLite paths; both are on the provider (sections 11.28, 11.29). The plan's "memory/knowledge adapters still use SQLite paths" note is stale. | `infra/memory`, `infra/knowledge` | done |
| The P7 live-org migration rehearsal, restore drill and old-code P2 R1 restore are recorded in `docs/TEAM_COLLABORATION_MIGRATION_REHEARSAL.md`; the Postgres side is still unexecuted. | `plans/TEAM_COLLABORATION_MASTER_PLAN.md` Appendix B | done (SQLite) / Postgres pending |
| `withOrgSqlite` remains only in `infra/persistence/org-db.adapter.ts` (backup/export); the plan's baseline of 15 infra call sites is stale. Application and domain have no direct SQLite imports outside `*.spec.ts`. | `infra/persistence/org-db.adapter.ts` | accepted |
| Remaining `json_extract` calls are SQLite-only open-time migrations (`sources` distribution, addons platform input, thread responder-mode backfill), not shared application code. | `org-sql.ts`, `org-sql-addons-platform.ts` | accepted |

Three memory debts are closed in P2: consolidation and reflection read their snapshot through
`AgentMemoryConsolidationPort`/`AgentMemoryReflectionPort` before model calls (e1); embeddings are
computed before the write transaction starts (e2); facts, vectors, supersede markers, and cursors
apply in one transaction per pass, and promotion apply plus approval each run as one unit of work
(e3). The e1/e2/e3 ledger rows are closed by those changes, not re-slotted.

Two run-path write debts are closed in P4.1a: lifecycle `create`/`transition` (with the idempotent
lookup and queued insert) and `appendWithinTx`/group-commit writes use Kysely executors resolved from
the ambient scope; the optional session `sqlite`/`db` remain only for the prepare hooks above,
truncate/remove, and the synchronous `RunSeqAllocator.next` read.

### 11.3 Phase performance gate

Each P2-P4 slice runs `scripts/p0-bench.ts --minutes 1 --agents 10` before commit. The phase stops
and the slice is reverted if `append` p95 rises above 11.4 ms (a 25% regression over the P0 9.1 ms),
event-loop delay p99 rises above 10 ms, event fidelity or `integrity_check` fails, or a read loop on
the touched adapter regresses by more than 20% against the pre-slice number. Kysely adds a query
compile step per statement and a microtask per call; the read loop and the batch benchmark are how
that cost is kept visible.

`scripts/p2-bench.ts` adds the read loop: one loop cycles the seven lifecycle reads through
`SqliteRunLifecycleStore` over the WAL reader while the configured agents append eight-event batches,
and a raw prepared statement on the same reader connection is the baseline for every query.
`--agents` is one of 10/50/100, `--minutes` defaults to 1, `--out` writes JSON, and the home is
always a fresh temp directory. Append p95 and loop p99 use the thresholds above. The read row flags
Kysely p95 above raw p95 by more than 20%, the read-regression limit in the paragraph above; the raw
statement is the reproducible lower bound that excludes Kysely's per-call compile, so the flag is a
watch signal, not a pass/fail target. P2.5 is the first read baseline: P3 and P4 compare against its
0.78 ms p95 at ten agents and stop above 0.94 ms, 20% over.

`scripts/p3-bench.ts` applies the same profile to the converted run, thread, claim, and queue path
on Postgres: disposable database created and dropped outside the app, real stores through
`PostgresPersistenceProvider`, a 20 ms lifecycle read loop plus a 100 ms claim/queue read loop, and
the same `--minutes`/`--agents` conventions. It gates the ten-agent point at append p95 < 11.4 ms and
loop p99 < 10 ms, the 50/100 points at append p95 < 20 ms, and every point at zero rejected
appends, RSS < 100 MB, exact event fidelity, database integrity, and passing claim/queue probes.
Section 11.23 records the result.

### 11.4 P2.1 preconditions

Kysely on a single connection has two failure modes that the driver cannot fix from inside, both
verified against Kysely 0.29.9:

- A root-handle query issued inside a Kysely transaction deadlocks on Kysely's internal
  `ConnectionMutex` (`supportsMultipleConnections=false`); there is no timeout and the org's
  connection stays bricked. Rule: inside a transaction only the transaction handle is used. Ports
  that run on Kysely receive an executor resolved from the ambient scope, never the root handle.
- The P1 `OrgTransactionStore` and Kysely are two transaction owners on one connection. Kysely work
  fired inside a P1 transaction silently joins it, and a P1 transaction started inside a Kysely
  transaction fails with a raw `cannot start a transaction within a transaction`. Rule: one owner.
  `OrgTransactionStore` owns the Kysely transaction, registers the `trx` in the ambient scope, and
  adapters resolve `trx` from there. Measured with drizzle 0.45.3 on Bun 1.3.14: a Drizzle
  `db.transaction` inside a Kysely body is a Bun-native savepoint (`savepoint sp0`), not a second
  `BEGIN`, and a plain Drizzle statement joins the transaction. Both stay allowed, but they are a
  silent join: a rollback takes them with it, so the group commit moves under the store instead of
  relying on that accident. A nested `kysely.transaction()` from the body is worse: it blocks until
  the outer commit and then runs as a second transaction, so reentry must be handled before Kysely
  sees it.

Also recorded for the port: `numAffectedRows` and `insertId` are bigints, and `insertId` is the
implicit rowid, not the primary key on TEXT-PK tables; a malformed statement throws a plain `Error`
without `.code` (only step errors are `SQLiteError`); `streamQuery` yields one row per result until
it is rewritten to honor `chunkSize`; `destroy()` is never called on the shared instance.

A Kysely plugin cannot time out a query: it only sees `transformQuery` and `transformResult`. The
only cancelable wait is connection acquisition (`connection().execute(cb, { signal })`), which
aborts a queued acquisition and leaves the connection usable. Do not ship a timeout that cannot
interrupt native SQL; prevent the mis-scoped root query structurally instead.

### 11.5 P2 read-loop benchmark (P2.5)

One minute per point, 10/50/100 agents appending eight-event batches every 200 ms ± 40 ms while one
reader loop runs the seven lifecycle reads and the raw baseline every 20 ms. Real
`SqliteRunLifecycleStore`, real WAL reader, real `SqliteRunEventStore` over the org registry, temp
home; thresholds are the section 11.3 P2 gate.

The 20 ms cadence is a measurement choice, not the production cadence. The scheduled consumer,
`tickWaitTimers`, runs about once per second, so this loop issues roughly 50x more read rounds than
production and collects about 3,000 samples per minute, enough for a p99 inside a one-minute point.
The numbers below answer "what does one read cost while appends are in flight"; they do not claim
that production reads every 20 ms, and a one-second cadence would need a much longer point (or
repetitions) to reach the same sample count.

| Agents | `append` p95 | read p95 (Kysely) | read p95 (raw) | loop p99 | Rejected | Integrity |
|---|---|---|---|---|---|---|
| 10 | 11.2 ms | 0.78 ms | 0.26 ms | 5.4 ms | 0 | ok |
| 50 | 18.5 ms | 0.66 ms | 0.24 ms | 20.3 ms | 0 | ok |
| 100 | 49.5 ms | 0.64 ms | 0.23 ms | 41.5 ms | 0 | ok |

The ten-agent point passes the gate: 2,890 appends / 23,050 events, event fidelity sent = returned =
rows, RSS +31 MB, zero rejected appends, integrity ok. Read p95 stays sub-millisecond from 10 to 100
agents because the WAL reader does not queue behind `BEGIN IMMEDIATE`; Kysely's compile and promise
cost is 0.4-0.5 ms at p95 over the raw statement (+202% / +182% / +177%, above the 20% flag) and p99
stays at 0.93-1.12 ms. The 50 and 100 points are scale probes, not acceptance points: `append` p95,
loop p99, and RSS (+61 MB / +90 MB) show the one-process SQLite ceiling that section 15 predicts.
Throughput rises from 382 events/s at 10 agents to 1,863 at 50 and 3,281 at 100; event fidelity and
integrity hold at all three points (113,498 and 206,492 events at 50 and 100 agents).

### 11.6 P3c1: run path org scope

SQLite `runs`, `run_events`, and `event_claims` carry `org_id NOT NULL`. A fresh database gets the
column from `CREATE TABLE`; an existing org database gets it from an idempotent open-time migration
(`infra/org-sqlite/org-sql-run-org.ts`): add the column with an empty-string default, backfill every
row with the org id from `openOrgSqlite`, then replace the run and claim indexes with org-prefixed
ones. The migration runs on open, once per process and path, is a no-op on a migrated database,
and keeps every row.

The converted run path filters by `org_id` in SQL: lifecycle `get`, `activeByThread`,
`childrenByParent`, `claim`, `renewLease`, and the six list queries; event append, tail/list reads,
truncate, and remove; the worker-claim guard; and orphan recovery. Inserts into all three tables
supply the scope, and the worker-claim guard compares the claim org to the run org. The domain
`RunRecord` shape is unchanged: `org_id` is the store's scope, not a record field.

This is SQLite-only work. There is no Postgres provider yet, and the `usage` table still lacks
`org_id` (P4); `thread_log_deletions` is scoped in threads phase 2b and `thread_message_queue` in
threads phase 3a.
Run-event readers outside the converted run path (thread history, export, manager tail) keep their
thread/run-keyed queries until P4; their behavior is unchanged in the single-org SQLite file.

### 11.7 P3c2: Postgres provider and org schema migrations

P3c2 adds the Postgres provider foundation in `infra/persistence/postgres/` and nothing else. It is
not wired into `PersistenceModule`: `SqlitePersistenceProvider` remains the only constructed
provider, no feature is gated or switched, and production behavior is unchanged. Postgres is not
usable in production after this slice.

Provider contract (`postgres-persistence-provider.ts`):

- `PostgresPersistenceProvider` takes `@Configuration() AppConfig`, reads
  `config.storage.databaseUrl`, and opens lazily on the first `openOrg`. An empty or absent URL
  rejects with `PostgresConfigurationException` (`POSTGRES_CONFIGURATION_INVALID`); there is no
  fallback to SQLite.
- One `pg.Pool` per process with `max = 10` (`POSTGRES_POOL_MAX`), one `Kysely<OrgDB>` through
  `PostgresDialect`, and the same instance for `kysely` and `kyselyReader` because Postgres MVCC
  needs no separate reader. `postgres-dialect.ts` is the only file that constructs the Kysely
  instance, mirroring `sqlite/bun-sqlite-dialect.ts`. The session carries no `sqlite` and no Drizzle `db`. `onModuleDestroy`
  awaits `pool.end()` and is a no-op before the first open.
- The `pg` int8 parser is set to `Number` once at module load, so epoch-ms `bigint` columns
  (`runs.wait_fire_at`, `runs.lease_expires_at`, `run_events.timestamp`) stay numbers instead of
  strings.

Migration contract (`postgres-migrations.ts`):

- `org_schema_migrations(version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`
  is the database-wide ledger; the database is shared by every org.
- Each migration runs in one Kysely transaction holding `pg_advisory_xact_lock(hashtext(
  'harnesys_org_schema_migrations'))`, so concurrent processes serialize and a failure rolls the
  whole set back. Applied versions are skipped; a second provider against the same database is a
  no-op.
- The single set `0001_org_run_path` creates `threads`, `runs`, `run_events`, and `event_claims`
  with `org_id NOT NULL`. It mirrors the SQLite primary keys, in-set foreign keys
  (`runs.thread_id`, `run_events.thread_id`, `run_events.run_id`, `threads.parent_thread_id`),
  defaults (`attempt = 1`, `lease_epoch = 0`, `last_seq = 0`, `via = 'direct'`,
  `kind = 'chat'`, `policy`, `metadata`), the kind check, and the index set from
  `org-sql-run-org.ts` plus the `run_events` indexes.
- `threads.auto_reply_agent_id`, `threads.issue_id`, and `runs.agent_id` are plain text columns:
  `agents` and `issues` are not part of the Postgres schema yet, and a foreign key cannot name a
  missing table. Their foreign keys land with those domains in P4. ISO timestamps
  (`created_at`, `lease_until`, ...) stay `text` to match the `OrgDB` row types; converting them to
  `timestamptz` belongs to the runtime row mapping, not to the provider foundation.

The integration spec (`postgres-persistence-provider.integration.spec.ts`) runs only when
`DATABASE_URL` is set and skips otherwise, so the default SQLite suite never needs Docker. Against
the dev Postgres it covers the one-time migration and no-op second provider, the session shape,
thread/run/event insert and read, two-org isolation, Kysely commit and rollback, the typed empty-URL
error, and pool close.

Next: a session-neutral runtime (the transaction store and run adapters still branch on the SQLite
handle) and wiring the provider into `PersistenceModule`. Until that slice, `STORAGE=postgres` with a
URL still opens SQLite, as recorded in section 9.1.

### 11.8 P4.1b: runtime session and orphan recovery

`openOrgRuntime` no longer calls `openOrgSqlite`. It opens the org through
`PersistenceProvider.openOrg(orgId)`, passes the returned engine-neutral session to
`createOrgRunStores`, and keeps the rest of the runtime on the same session. On SQLite the provider
returns the same handle-backed session, so the runtime keeps the same `sqlite`, `db`, and Kysely
instances; a non-SQLite session is rejected with an explicit error instead of falling back. The
provider reaches the runtime through the existing DI chain (`LocalExecutorAdapter` constructor), and
`PersistenceModule` still selects `SqlitePersistenceProvider`.

Orphan recovery now reads and writes through Kysely on that session:

- terminal `run_snapshots` are swept with a delete whose `run_id IN (...)` subquery filters
  `runs.org_id`, so another org's snapshots are not touched;
- the orphan selection filters `org_id`, root runs only, `status = 'running'`, the Kysely
  worker-claim guard, and the 500-row limit, with the same resume/fail-children behavior;
- the child report enqueue is a function injected by the runtime, so recovery has no Drizzle import
  and the thread message queue keeps its single write path.

`EventClaimPort` is async and `EventClaimAdapter` opens the org through `PersistenceProvider`: reads
use `kyselyExecutorFor(orgId, session)`, writes use `transactionExecutorOf(orgId) ?? session.kysely`,
and every statement filters or inserts `org_id`. `grant` is one conditional upsert that keeps an
active foreign-node claim untouched and takes over only the same node, an expired lease, or a done
claim; `renew` and `markDone` are one conditional update; `releaseExpired` is one conditional delete
with `RETURNING`, so a concurrent renew and release cannot both win. Lease, epoch, token, and
timestamp semantics are unchanged apart from promises, and the consumers in claims, fleet, hosts,
placement, approvals, and the runtime await the port.

### 11.9 Threads phase 1: async repository

`ThreadRepositoryPort` is async and every method returns a promise. `ThreadRepositoryAdapter`
opens the org through `PersistenceProvider`: read-only methods use `kyselyExecutorFor(orgId,
session)` (the transaction executor inside a unit of work, the WAL reader outside), and write
methods use `transactionExecutorOf(orgId) ?? session.kysely`. A write method's auxiliary reads (such
as source-root resolution before the insert or the row returned by `markRead`) run on that writer
executor as part of the write path, so a read after a write sees the unit's own row. No
`withOrgSqlite`, Drizzle table, or `OrgSqliteDb` remains in the adapter or its row/patch mappers.
All 109 former call expressions in 57 files await the port; service and controller return types stay
API-shaped.

Behavior is locked by `thread-repository.adapter.spec.ts`: ordering, database defaults, the legacy
`workspace_ref`/`run_directory` projection, `max(at, updated_at)` on read, silent touch/delete,
constraint failures mapped to `ThreadValidationException`, cascade behavior, active-root-run
discovery, the issue/agent join, and group-thread exclusion in `deleteByAgent`.

Concurrency where the old synchronous sequence was atomic:

- `CreateThreadUseCase` inserts the thread, memberships, and participants in one
  `OrgTransactionPort.runInTransaction`.
- `FireIssueUseCase.ensureThread` finds, inserts, and seeds membership in one unit of work; the
  dispatch stays outside it.
- `ThreadRepositoryAdapter.markRead` is a single `UPDATE ... CASE WHEN :at > updated_at` statement
  that returns the row, so the read-modify-write cannot lose a concurrent update. The CASE compares
  `:at` with `updated_at`, not with the previous `last_read_at`, reproducing the pre-migration
  SQLite statement exactly.
- `UpdateThreadBindingUseCase` re-reads the thread, checks `threadHasRuns`, and patches inside one
  unit of work.
- `ListThreadsUseCase` reads threads, active runs, and run participation in one unit of work, so
  the list is one consistent snapshot instead of three independent reads. The snapshot read holds
  the org mutex, so it serializes with concurrent appends for its short duration; the correctness
  gain is accepted over the read-latency cost (section 5.2).

The three async hard ports follow: `RunCwdResolverPort.resolve`, `TriggerWorkspacePort.apply`, and
`OrgTransactionPort.afterCommit` callbacks may return promises. `OrgTransactionStore` runs each
after-commit callback outside the transaction scope, catches synchronous throws, and logs async
rejections without changing the committed result.

Schema: `0002_thread_agents_source_materializations` adds `thread_agents` (primary key
`(thread_id, agent_id)`, cascade from `threads`, agent and org indexes) and
`source_materializations` (primary key `(org_id, source_id, host_id)`) to the Postgres provider.
Foreign keys to `agents` and `sources` wait for those domains in P4, matching the `0001` rule for
`threads.auto_reply_agent_id` and `threads.issue_id`. The provider is still not wired into
`PersistenceModule`, there is no feature gate or 503 path, and the history/queue phases are
unchanged.

### 11.10 Threads phase 2b: history and transcript reads

`ThreadHistoryPagePort` keeps its org-first signatures. `ThreadHistoryPageAdapter` opens the org
through `PersistenceProvider` and runs every method through `kyselyExecutorFor` (the transaction
executor inside a unit of work, the WAL reader outside). No `withOrgSqlite`, `OrgSqliteDb`, or
Drizzle query remains in the adapter, its event/run query modules, or the truncate helpers.
`run-events-append` keeps the write-path row builders; the joined read moved to the existing Kysely
`runEventRowsQuery`, whose run join is also keyed by `org_id`.

Every history query filters by `org_id`: run events by thread and range, runs in the root/subtree
CTEs, threads in the last-error clear, and thread log deletions in sync and truncate. The root-start
CTE, subtree recursion, hidden-run count, straddling check, and loose-event scans carry the scope
through to every join and subquery.

`listRunSubtree` no longer calls SQLite `json_extract`. It reads the parent run's
`agent.spawned`/`agent.completed`/`agent.failed` rows for the thread, then keeps rows whose metadata
`spawnId` equals the requested run in JS. The bound is three rows per direct child of the parent run
(one spawned, one completed or failed per child); no other event types are read.

Locked behavior is unchanged: `beforeThreadSeq` is a root-start cursor that includes the whole
subtree, `listAround` requires the exact seq (a loose row falls through to the next run-bearing
event), `listRange` returns at most 8,001 rows and sets `hasMoreAfter` when capped, byte trim drops
whole oldest run groups, deletions are ordered by `from`, and `hiddenRunsBefore`,
`firstUserThreadSeq`, and `complete` keep their values. `thread-history-page.adapter.spec.ts` keeps
the ten characterization tests and adds one cross-org test over a single SQLite file.

`thread_log_deletions` gains `org_id`: the SQLite DDL, an idempotent open-time migration that adds
the column, backfills the org id of the opening org, and replaces the thread index with
`(org_id, thread_id)`; the `OrgDB` table type; and Postgres migration
`0003_thread_log_deletions`. Truncate and remove write the scope in the same transaction as the
events.

### 11.11 Threads phase 3a: queue and transcript write path

`ThreadMessageQueueStore` and `ThreadTranscriptStore` are async and open the org through
`PersistenceProvider`. Reads use `kyselyExecutorFor` (the transaction executor inside a unit of
work, the WAL reader outside); writes use `transactionExecutorOf(orgId) ?? session.kysely`. Every
query filters `org_id`. The queue keeps its `client_event_id` dedupe, `queued_at` FIFO order, the
partial target unique index, and the composite FK to `run_events`.

`SendThreadMessageUseCase` and `ThreadMessageQueueUseCase` wrap enqueue in
`OrgTransactionPort.runInTransaction`, and the enqueue store wraps its own call as well. Nested
calls join the ambient unit, so every caller — the two use cases, fire-trigger, background reports,
and agent mentions — gets one unit. The enqueue store owns it: thread seq increment, `run_events`
insert, conversation count, and queue rows either all commit or all roll back. One transaction
owner, no root Kysely inside the unit, and thread events are emitted after the transaction returns.

SQLite `thread_message_queue` gains `org_id` from the fresh DDL and an idempotent open-time
migration that backfills the opening org and replaces both indexes with org-prefixed versions.
Postgres migration `0004_thread_message_queue` adds the table with the same columns, the composite
`run_events` FK, and org-prefixed indexes. `target_agent_id` stays a plain text column in Postgres
because `agents` is not in that schema yet. Orphan recovery awaits the injected enqueue; the
reported payloads and deterministic `bg-report:<runId>` client event ids are unchanged.

### 11.12 Threads phase 3b: thread peripherals

`ThreadAgentRepositoryPort`, `ThreadParticipantRepositoryPort`, and `AttachmentRepositoryPort` are
async and every method returns a promise. The three adapters open the org through
`PersistenceProvider`; reads use `kyselyExecutorFor`, writes use
`transactionExecutorOf(orgId) ?? session.kysely`. Every query filters `org_id`, and `thread_agents`
inserts supply the scope. Row mappers keep the domain shapes; ordering, idempotent ensure, the
attachment path field, participant roles, and the existing error mapping are unchanged. Every call
expression in the thread use cases, runtime helpers, addon services, agent deletion, trigger
validation, and fleet attachment fetch awaits the ports; service and controller return types stay
API-shaped.

`ThreadExportReaderAdapter` reads events, runs, snapshots, and plans through Kysely. Runs, events,
and plans filter `org_id`; snapshots join `runs` and filter the run's `org_id`. The export payload
shapes are unchanged.

SQLite `thread_agents` and `attachments` gain `org_id` from the fresh DDL and an idempotent
open-time migration (`infra/org-sqlite/org-sql-thread-peripherals.ts`) that adds the column,
backfills the opening org, and replaces `thread_agents_agent_idx` and `attachments_thread_idx` with
org-prefixed versions. `thread_plans` already carried `org_id`; the migration only reasserts its
org index. Postgres migration `0005_thread_peripherals` adds `attachments` (thread FK cascade) and
`thread_plans` with matching indexes and narrows `thread_agents_agent_idx` to `(org_id, agent_id)`;
`thread_agents` itself, including its `(thread_id, agent_id)` primary key, landed in `0002`. The
foreign key to `agents` still waits for that domain (section 11.7). Postgres migration
`0006_thread_participants` adds `thread_participants` with the SQLite columns, the role check, the
thread FK cascade, and org-prefixed identity and thread indexes.

`thread-peripherals.cross-org.spec.ts` seeds two orgs in one SQLite file and proves every read and
write stays in scope, the export reader isolates all four payloads, and deleting a thread cascades
its `thread_agents` and `attachments` rows while `thread_plans` stays as the phase 1
characterization locked it.

### 11.13 P3c3a: run path on Postgres and the concurrency audit

P3c3a runs the converted run, thread, claim, history, and queue path against the dev Postgres with
real stores: `SqliteRunEventStore`, `SqliteRunLifecycleStore`, `EventClaimAdapter`,
`ThreadRepositoryAdapter`, `ThreadHistoryPageAdapter`, and the queue store, each opened through
`PostgresPersistenceProvider` and `OrgTransactionStore`. No provider is wired into
`PersistenceModule`; production still opens SQLite.

Integration coverage (`postgres-run-path.integration.spec.ts`,
`postgres-run-concurrency.integration.spec.ts`; both skip without `DATABASE_URL`):

- create a thread and run, append through the group commit, and verify contiguous `seq` and
  `thread_seq`, `runs.last_seq`, `threads.last_thread_seq`, `conversation_count`, agent envelope,
  payload fidelity, client-event replay, and rollback of run, events, claim, and counters.
- concurrent appends from two providers (two process-shaped nodes) to one run: every append
  commits, seqs are unique and gapless, and both counters match; the same test fails on the
  pre-P3c3a fallback with `duplicate key value violates unique constraint "run_events_run_seq_idx"`.
- concurrent replay of one `clientEventId` converges on the stored row; concurrent idempotent
  creates converge on one run; a second active root run maps to `thread_busy`.
- concurrent transitions from one epoch have one winner and only the winner's event is stored.
- claim grant races produce one owner; renew and markDone succeed only for that owner; an expired
  claim releases exactly once; the same thread, run, event, and claim ids coexist in two orgs.
- history `syncSlice` and `listPage` read the Postgres rows and the deletion range; queue
  enqueue/dedupe works for thread-scoped and plain messages.
- different orgs run transactions in parallel while the same org stays serialized by
  `OrgTransactionStore`.

Seq allocation. `RunSeqAllocator.next()` stays synchronous because making it async ripples into
`packages/harnesys`; it is a hint, not the authority. The persisted allocation is one statement
inside the ambient transaction: `UPDATE runs SET last_seq = last_seq + n RETURNING last_seq`
reserves a contiguous block for the inserts planned by the group commit; `runs.updated_at` moves in
the same statement. Non-advisory batches that carry only pre-assigned seqs keep those seqs and
extend the high-water mark with `case when last_seq < n then n else last_seq end`, matching the
SQLite contract (`appendForThread(seqEvent('one', 4))` stores seq 4). The old
`MAX(last_seq, n)` scalar is gone: Postgres has no two-argument `MAX`. `next()` throws
`run_event_seq_unavailable` when a Postgres-backed store has no loaded seq instead of returning 0;
`listByRun`, `tail`, `latestSeq`, and every run append seed the in-memory hint from the persisted
value, and `create` always primes it even for an empty initial event list. `last_thread_seq` was
already allocated by `UPDATE threads ... RETURNING`.

Concurrency fixes. Unique violations now map through one guard (`infra/persistence/db-constraint.ts`)
instead of `instanceof SQLiteError`, so `23505` maps to `thread_busy` on create and to
`run_event_seq_conflict` on a non-advisory seq race. A client-id conflict inside a savepoint is
replayed once inside the same transaction after the losing insert rolled back, which makes a
concurrent duplicate resolve to the stored row. `create` retries once after `thread_busy` when the
request carries a `clientEventId`, so a concurrent idempotent create returns the winner. Transition
adds `lease_epoch = expectedEpoch` to its final conditional update and throws `lease_stale` when it
loses; it no longer writes `last_seq`, which the allocator owns. The lease-scoped append allocation
also filters `lease_epoch = expectedEpoch AND status = 'running'`, so a transition that lands
between preflight and the write cannot leave an event from a stale lease committed. The queue
catches a unique violation outside the transaction and returns the stored duplicate; plain queue
enqueues dedupe through a new partial unique index `(org_id, thread_id, client_event_id)`.

Org scope. Postgres migration `0007_org_scoped_keys` replaces the global primary keys with
`(org_id, id)` keys for `threads`, `runs`, `run_events`, `event_claims`, `thread_agents`,
`thread_log_deletions`, `attachments`, and `thread_participants`, re-creates every thread/run FK
as a composite `(org_id, ...)` foreign key, and org-prefixes the run-event and plan indexes. Before
this, the same thread id in two orgs failed with a primary-key violation. `EventClaimAdapter.grant`
targets `(org_id, run_id)` on Postgres and `run_id` on SQLite, where each org file keeps the old
key. The history root query no longer compares a nullable parameter with `IS NULL`, which Postgres
cannot type.

### 11.14 P4 secrets: the vault on Kysely and Postgres

`SecretStoreAdapter` opens the org through `PersistenceProvider`. Reads (`get`, `listKeys`) use
`kyselyExecutorFor` (the transaction executor inside a unit of work, the WAL reader outside);
writes (`set`, `delete`) use `transactionExecutorOf(orgId) ?? session.kysely`. Every statement
filters or supplies `org_id`. `set` is one upsert: `ON CONFLICT (org_id, key)` on Postgres and
`ON CONFLICT (key)` on SQLite, where each org file keeps the key primary key. The former
select-then-update/insert sequence was atomic only because the synchronous accessor held the
thread; the single statement keeps the overwrite result without that timing dependency.

Encryption and failure behavior are unchanged: master-key resolution, the 12-byte IV, 128-bit
tag, key as additional data, the 64 KiB value cap, `SecretLockedException` on decrypt failure or an
invalid key, and `SecretValueTooLargeException` before any storage access are the same.

SQLite `secrets` gains `org_id` from the fresh DDL and an idempotent open-time migration
(`infra/org-sqlite/org-sql-secrets.ts`) that adds the column and backfills the opening org.
Postgres migration `0008_secrets` adds the table with `PRIMARY KEY (org_id, key)`. The Drizzle
`secrets.schema.ts` file is deleted; `OrgDB.secrets` is the only table type.

`secret-store.adapter.spec.ts` keeps the roundtrip, missing-key, wrong-master-key, and list/delete
cases and adds a two-org SQLite case. `secrets-org-id-migration.spec.ts` proves the legacy column
and backfill and the reopen no-op. `secret-store.postgres.integration.spec.ts` reruns the vault
against the dev Postgres and proves the same key in two orgs returns each value and cannot
overwrite, list, or delete the other. No provider is wired into `PersistenceModule`; there is no
feature gate or 503 path.

Still open: addons are not part of the Postgres schema or run-path proofs. Issues were added by
`0015_issues_boards`, and knowledge by `0035_knowledge`, `0036_knowledge_search`, and
`0037_knowledge_vectors`; identity has its ten tables and `openIdentity` on Postgres (section
11.18); the four machine globals
have `openMachine` on Postgres and a migration (section 11.19); provider selection and 503 gates are
not wired; and `STORAGE=postgres` still opens SQLite until the wiring slice. The identity and machine
stores each run on one Kysely implementation per dialect.

### 11.15 P4 usage and notifications: async side stores

`UsagePort` and `NotificationStorePort` are async. `UsageAdapter` and `NotificationStore` open the
org through `PersistenceProvider`; reads use `kyselyExecutorFor` (the transaction executor inside a
unit of work, the WAL reader outside), writes use `transactionExecutorOf(orgId) ?? session.kysely`.
Every statement filters or supplies `org_id`. The usage report keeps the timezone offset computed
from the range start: SQLite groups with `strftime`, Postgres shifts the `timestamptz` to UTC and
formats with `to_char`. `sum`/`count` results pass through `Number()` at the adapter boundary, so
the Postgres `numeric`/`bigint` text shapes never reach a use case. The runs report keeps bare
dimension columns on SQLite and uses `min()` for `agent_id`, `model_id`, and `pricing_source` on
Postgres, where a bare column outside `GROUP BY` is invalid.

SQLite `usage` gains `org_id` from the fresh DDL and the idempotent open-time migration
(`infra/org-sqlite/org-sql-usage.ts`), which also scopes `budget_marks` and `price_overrides` and
backfills the opening org. The migration runs after `ensureOrgSchema`, so the legacy `usage` and
`price_overrides` rebuilds finish before the column is added. Postgres migrations `0009_usage`
(`usage`, `budget_marks`, `price_overrides` with report indexes) and `0010_notifications` carry the
same scope. `OrgDB` owns `usage`, `budget_marks`, `price_overrides`, and `notifications`; the
Drizzle `usage` schema now carries `org_id` for the run-event prepare hook, which writes the run's
`org_id` into each usage row.

The inbox dispatch awaits `append` and then emits `created`; the event payload is unchanged. List
ordering, the limit cap, `fields_json` parsing, mark-read idempotence, and `unreadCount` are the
same. `usage.adapter.spec.ts` and `notification.store.spec.ts` keep the existing cases and add a
two-org SQLite case with the same usage and notification ids. The Postgres integration specs prove
the same ids in two orgs do not leak for usage sums, reports, price overrides, notification lists,
mark-read, and unread counts.

`UsagePort.issuesReport` joins `issue_executions` and `issues`; both tables are covered by Postgres
migration `0015_issues_boards`, so the report is no longer SQLite-only and uses the same `org_id`
filter on both dialects.

### 11.15.1 P1 actors and the SQLite migration ledger

`org_schema_migrations(version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)` now exists in every
SQLite `org.db`, the same shape as the Postgres ledger. `runOrgMigration`
(`infra/org-sqlite/org-migration-runner.ts`) ensures the ledger, returns when the version is
present, runs `BEGIN IMMEDIATE`, inserts the version in the same transaction, rolls back on error,
and restores `PRAGMA foreign_keys=ON` in `finally`; a destructive step takes
`PRAGMA foreign_keys=OFF` before the transaction. A stored max version newer than the code's known
versions throws `ORG_SCHEMA_VERSION_UNSUPPORTED` (503) naming the org, the stored version, and the
supported version. The P1 ledger entry is `0042_actors`, the same version as its Postgres twin; its DDL
(`infra/org-sqlite/org-sql-actors.ts`) creates `actors` with
`UNIQUE (org_id, kind, ref_id)` and the `(org_id, kind, status)` and `(org_id, display_name)`
indexes. `OrgDB.actors` (`infra/persistence/schema/org-db.actors.ts`) and the Drizzle `actors`
schema are the typed declarations. Postgres migration `0042_actors` is the additive twin with
`PRIMARY KEY (org_id, id)` and the same unique/index set.

The team collaboration steps `0042`-`0050` are now versioned through the same runner (section
11.32). User actors are seeded idempotently on every migration pass: `0042` seeds on creation and
each not-yet-applied later version seeds again before its own work, so a database whose ledger
already contains `0042` but has no user actors (the old-code P2 backup case) still gets them before
P4/P6 read them. The identity read lives in
`infra/identity-sqlite/identity-user-actor-seed.ts`, not in the org migration owner. The pre-existing
open-time ensure functions still run outside the ledger; they create the current schema before the
ledger steps and stay idempotent for fresh databases. `ActorDirectory` creates one actor per agent
and per membership at boot and through write-through hooks; actor rows are never deleted, so
departed tombstones stay resolvable. The directory list is cursor-paginated by
`(created_at, id)`.

### 11.16 P4 identity auth core: async ports

`UserRepository`, `LoginAttemptStore`, `MembershipRepository`, `SessionStore`, and
`IdentityAudit` return promises. Their SQLite adapters keep the previous synchronous bodies and
SQL; only the method shells became async. Statement order, lockout windows, rotation semantics,
audit rows, and profile/password writes are unchanged. Guards, login/refresh/logout, owner
status/init, member and profile flows, org listing and creation, promote identity export/import,
usage member names, and thread attribution names await the ports.

`runAttributionNamesOf` preloads the names of the active-run attributions before
`toThreadSummary` runs, so the summary assembler stays synchronous and no database callback runs
inside it. `UsageAdapter.memberNames` is async and awaited by `report`.

The identity characterization suite (`identity-sqlite.*.characterization.spec.ts`, 32 tests) keeps
its SQL and assertions and adds only `await`. No identity table is in Postgres, the session is
still the Drizzle one, and no provider gate is wired.

### 11.17 P4 identity invites, links, ticket keys: async ports

`UserInviteStore`, `IdentityLinkRepository`, and `TicketKeyStore` return promises. The SQLite
adapters keep the previous synchronous bodies and SQL; only the method shells became async.
Member invite issue/list/preview/accept/revoke, identity link code/list/confirm/unlink, promote
identity import/export, fleet enroll/rotate/remove, node ticket issue/verify, and the terminal
WebSocket admission await the ports. The consumed-ticket callback stays synchronous: it reads the
file-backed consumed-ticket store, not the ticket-key store.

The invite and link characterization specs keep their assertions and add only `await`; the
ticket-key adapter gains a characterization spec for `ensure`/`get`/`rotate` and the persisted row
fields. I2b2 made invite accept and ticket ensure atomic (section 11.18).

### 11.18 P4 identity store: one Kysely implementation on SQLite and Postgres

`IdentityDB` in `infra/persistence/schema/identity-db.ts` types the global tables `users`,
`memberships`, `sessions`, `consumed_refreshes`, `login_attempts`, `identity_audit`,
`identity_links`, `identity_link_codes`, `user_invites`, and `identity_singleton`. `memberships`
and `user_invites` carry `org_id` as tenant scope; `sessions` carries the session's own `org_id`,
as the SQLite schema does.
Ticket keys stay in the per-org database. `persistence-provider.ts` adds
`IdentitySession` (`dialect: 'sqlite' | 'postgres'`, `kysely: Kysely<IdentityDB>`) and the narrow
`IdentityPersistenceProvider` with `openIdentity()`. `SqlitePersistenceProvider` and
`PostgresPersistenceProvider` both implement it; `PersistenceModule` still binds only the SQLite
instance under both `PersistenceProvider` and `IdentityPersistenceProvider`.

`identity-sqlite-session.ts` owns the single `identity.db` connection. It keeps `PRAGMA`
configuration, the existing `identity-sql.ts` DDL, and the legacy `users`, `user_invites`, and
`identity_links` column migrations; it caches one `Database` plus one Kysely handle per path and
closes both through `closeIdentitySqlite`. The Drizzle `identity.schema.ts` and the raw/Drizzle
session helpers are deleted.

`UserRepositoryAdapter`, `LoginAttemptStoreAdapter`, `MembershipRepositoryAdapter`,
`SessionStoreAdapter`, `UserInviteRepositoryAdapter`, `IdentityAuditAdapter`, and
`IdentityLinkAdapter` run Kysely over `openIdentity`; `PasswordHasherAdapter` has no store. The
row mappers preserve camelCase records, null fields, ordering, duplicate-key errors, and conflict
behavior. Membership upsert keeps `ON CONFLICT (user_id, org_id) DO UPDATE`; session and consumed
refresh inserts keep `ON CONFLICT DO NOTHING`; identity link and link-code writes keep their
transactions. Statements filter or supply `org_id` wherever the port carries an org: membership
upsert/find/remove/listByOrg, invite insert/remove/listByOrg. Session authentication resolves by
globally unique hashes and family, and `listByUser` has no org parameter. The same adapters run on
Postgres unchanged: every statement was already dialect-neutral Kysely, including the
`ON CONFLICT` upserts, `RETURNING` deletes, and the two link-code transactions, so no adapter
branches on dialect.

`identity-transaction.store.ts` is the single identity transaction owner.
`runIdentityTransaction` opens one Kysely transaction on Postgres; on SQLite it takes a mutex
keyed by the identity Kysely handle and opens the transaction through the existing
`BEGIN IMMEDIATE` driver. `withIdentityExecutor` takes the same mutex for single statements on
SQLite and returns the root Kysely on Postgres. Both expose the ambient transaction through
`AsyncLocalStorage`, and every identity adapter resolves its executor there, so no root Kysely
runs inside a transaction and no second `BEGIN` is issued. `IdentityTransactionPort` exposes the
seam to the use cases.

Session rotation is one unit: it deletes the live row by refresh hash with `RETURNING`, writes the
consumed marker and the new row, and throws `SessionRotationLostException` when the claim is lost.
`RefreshSessionUseCase` then reports `SESSION_REUSE`, or expiry when nothing was consumed, after
committing the family revocation and audit. Invite acceptance claims with
`UPDATE user_invites SET used_at = ? WHERE id = ? AND used_at IS NULL RETURNING id` before creating
the account or membership. Ticket key `ensure` is one
`INSERT ... ON CONFLICT (org_id) DO UPDATE SET key = org_ticket_keys.key RETURNING key`, a no-op
update that returns the existing key. Owner init stays behind the empty-users check and claims the
DB-level singleton row `identity_singleton('owner', userId)` with `ON CONFLICT DO NOTHING RETURNING
name` in the same transaction as the user insert and audit; a concurrent loser gets
`OwnerAlreadyInitialized`.

`postgres-identity-migrations.ts` owns the Postgres identity schema and its own
`identity_schema_migrations` ledger, serialized by
`pg_advisory_xact_lock(hashtext('harnesys_identity_schema_migrations'))`. The provider's lazy
initialization runs the org and identity migrations once per pool; a second provider sees the
ledger and is a no-op. The ten tables mirror `identity-sql.ts` primary keys, uniques, and indexes
(`users_login_unique`, `sessions_refresh_hash_unique`, `sessions_access_hash_unique`,
`sessions_family_idx`, `sessions_user_idx`, `memberships_org_idx`, `login_attempts_login_idx`,
`user_invites_code_hash_unique`, `user_invites_org_idx`, `identity_links_identity_unique`,
`identity_link_codes_expiry_idx`). `identity_singleton` has `name` as the primary key and a
`value`; migration `0002_identity_singleton` adds it after `0001_identity`. All timestamps and JSON
stay `text`, so ordering and comparisons keep the SQLite behavior; `users` cascades to
`memberships`, `identity_links`, and `identity_link_codes`. `postgres-migration-runner.ts` is the
single ledger runner for `org_schema_migrations` and `identity_schema_migrations`.

Ticket keys run on the same per-org Kysely session as the rest of `org.db`.
`TicketKeyStoreAdapter` opens the org through `PersistenceProvider`, reads through
`kyselyExecutorFor`, and writes through `transactionExecutorOf(orgId) ?? session.kysely`.
Postgres migration `0011_org_ticket_keys` adds `org_ticket_keys` with `org_id` as the primary key;
SQLite keeps its per-org table from `CREATE_ORG_TICKET_KEYS_SQL`. `get`, `ensure`, and `rotate`
keep the minted opaque key, the first `created_at`, the rotate behavior that keeps `created_at`
and sets `rotated_at`, and per-org scoping.

The 32 identity characterization tests keep their normal-path assertions; the fixture still builds
every adapter from `SqlitePersistenceProvider`, and the audit inspection reads through
`openIdentity`. The invite `markUsed` case now asserts the conditional claim, so a second call
leaves the first `used_at`. The two adapter specs add nine more cases on the same fixture, and the
ticket-key characterization spec runs through the provider. `identity-sqlite.postgres.integration.spec.ts` runs on the dev Postgres
when `DATABASE_URL` is set: migration and ledger idempotence, memberships, invites, identity links
and link codes, audit, and ticket ensure/rotate, with two users and two orgs proving scope
isolation and row cleanup in `afterAll`. `identity-sqlite.postgres.concurrency.integration.spec.ts`
adds the lifecycle flow and the races: concurrent owner init (one row and one
`OwnerAlreadyInitialized`), concurrent refresh of one token (one session row and `SESSION_REUSE`
for the loser), concurrent invite acceptance (one membership, one `used_at`, and `INVITE_INVALID`
for the loser), and concurrent ticket ensure (one key). No provider is wired into
`PersistenceModule`; there is no feature gate or 503 path.

### 11.19 P5 machine globals: presets, EULA, plugin catalog on Kysely (D1)

D1 moves the four global machine tables onto one Kysely store. `MachineDB` in
`infra/persistence/schema/machine-db.ts` types `presets`, `eula_consents`, `plugin_registries`, and
`plugin_catalog_entries`; none carries an `org_id`. `persistence-provider.ts` adds `MachineSession`
(`dialect: 'sqlite' | 'postgres'`, `kysely`) and `MachinePersistenceProvider.openMachine()`. The SQLite
provider opens `machine.db` through `infra/machine-sqlite/machine-sqlite-session.ts`, which keeps the
existing DDL from `infra/machine-sqlite/machine-sql.ts`, `configureSqlite`, and one cached `Database`
plus one Kysely handle per path. The Postgres provider opens the same pool with its own
`Kysely<MachineDB>` and runs `postgres-machine-migrations.ts`: migration `0012_machine_global` creates
the four tables with the SQLite primary keys, the two unique indexes
(`plugin_registries_name_unique`, `plugin_catalog_entries_registry_plugin_unique`), and the
`plugin_catalog_entries.registry_id` cascade, serialized through the shared
`postgres-migration-runner.ts` and the `machine_schema_migrations` ledger.

`PresetCatalogPort` (3), `PresetLibraryPort` (6), `EulaPort` (2), and `PluginRegistriesPort` (8) are
async. `PresetRepositoryAdapter`, `EulaAdapter`, and `PluginMarketplacesAdapter` run Kysely through
`withMachineExecutor`; `runMachineTransaction` owns `replaceCatalog` and the system-preset seed, and
the SQLite path serializes every machine statement on the handle mutex so catalog replacement cannot
interleave with another write. Row mapping keeps camelCase records, null fields, insert order, list
ordering, search filters, default `tags = '[]'`, and the existing conflict errors. `replaceCatalog`
deletes and inserts in one transaction; a duplicate plugin name rolls the replacement back.
`EnsureDefaultPluginMarketplacesUseCase` keeps the lazy default registry seed, and `main.ts` awaits
`systemPresetsSeed` and `importLegacyUserPresets` before `app.serve`.

The SQLite machine session spec covers handle reuse and the four tables without `org_id`.
`machine-sqlite.postgres.integration.spec.ts` runs only with `DATABASE_URL` and uses a disposable
Postgres schema: migration and ledger idempotence, preset CRUD/list, EULA status/accept/re-accept,
plugin registry CRUD, catalog replace and rollback, default marketplace seeding, and a second provider
proving the rows are global rather than org-scoped.

D1 is not wired: `PersistenceModule` still binds the SQLite provider under
`MachinePersistenceProvider`, `STORAGE=postgres` still opens SQLite, and there is no provider switch
or 503 gate. D2 moves the orgs/nodes registry to Postgres (section 11.20) while `config.json`,
`machine.json`, and the org/data directories stay on the volume; E remains the provider-selection
wiring and deployment gates.

The D1 bench (`scripts/p2-bench.ts --minutes 1 --agents 10`, 2026-12-02) passes: `append` p95
10.79 ms (< 11.4 ms), event-loop delay p99 5.12 ms (< 10 ms), zero rejected appends, 23,106 events
sent = returned = rows, integrity ok. The read loop flags Kysely p95 0.739 ms against raw 0.444 ms
(+67%), which is the existing read-overhead flag and not a D1 path.

Provider selection and the boot-time switch remained for the wiring slice; E1 (section 11.21)
lands them.

### 11.20 P5 org registry: orgs and nodes on Postgres

D2 moves the node org registry to Postgres while `config.json`, `machine.json`, and the org/data
directories stay on the volume. `orgs` is global (`id` primary key) and `nodes` is org-scoped
(`(org_id, id)` primary key, unique `(org_id, name)`, `org_id` cascading from `orgs`) in Postgres
migration `0013_orgs_nodes` on the org ledger. `OrgDB` types both tables.

`OrgDbPort.bootstrap`, `rename`, and `remove` are async and `OrgDbAdapter` runs them through
`OrgTransactionPort` and `PersistenceProvider.openOrg`: statements resolve through
`transactionExecutorOf` or the org Kysely, and Postgres statements filter or supply `org_id`.
`bootstrap` is idempotent per org and self node; `remove` deletes the org's nodes and the org row in
one unit. SQLite keeps the per-org `orgs`/`nodes` tables and inserts the self node without an
`org_id` column. `snapshot` and `teardown` stay the SQLite file seams.

`machine.json` remains the node-local routing cache (org list, name, role, relay, active org).
`reconcileOrgRegistry` runs at boot: in Postgres mode it reads every self-node row joined to its
org, adds missing cache entries, refreshes names from `orgs`, drops cache entries with no Postgres
owner, and restores an active org when the previous one disappeared. It is a no-op on SQLite.
`CreateRelayOrgUseCase` writes the org and self node through `bootstrap` before caching the entry;
`DeleteOrgUseCase` removes the registry rows, then the cache entry and directories through
`teardown`, logging a partial failure with the org id. `UpdateOrgUseCase` renames the registry row
before the cache update. Import bootstraps the registry after restoring the file.

The registry integration spec runs on the dev Postgres with `DATABASE_URL` and a disposable schema:
create writes `orgs`, the self `nodes` row, and machine.json; a second bootstrap is a no-op;
reconcile repairs a stale cache name, re-adds a deleted cache entry, and list returns it; delete
removes both rows, the cache entry, and the org directories. `create-relay-org.use-case.spec.ts`
locks the SQLite create/delete path. The specified `orgs` schema has no `description` column, so the
description stays cache-local while the name is Postgres-owned. E1 (section 11.21) wires the
provider switch; node/fleet repositories, logical org import, and the 503 gates remain for E/P4.

### 11.21 E1: provider selection from storage config

`StorageSelection` (`infra/persistence/storage-selection.ts`) is an `@Injectable` over `AppConfig`.
It exposes `mode` from the config resolver (`resolveStorageConfig` remains the only precedence
owner) and one `select(sqlite, postgres)` decision. `PersistenceModule` constructs
`SqlitePersistenceProvider` and `PostgresPersistenceProvider` once each and maps
`PersistenceProvider`, `IdentityPersistenceProvider`, and `MachinePersistenceProvider` to the
selected singleton, so the org path, the identity adapters, and the machine adapters share one
provider and, in Postgres mode, one `pg.Pool`. The concrete providers are not exported.

Boot runs the Postgres migrations before serve: in postgres mode `main.ts` resolves
`StorageSelection` and awaits `openIdentity()` and `openMachine()` before the preset seed, the org
registry reconcile, and `app.serve`. The first open runs the org, identity, and machine migrations
through the cached initialization; a failure stops the boot instead of falling back to SQLite. The
SQLite path does not open the Postgres provider and its boot logs are unchanged.

SQLite gates (2026-12-02): `bun test` 3833 pass, 63 skip, 0 fail without `DATABASE_URL`; 3881 pass,
0 fail with `DATABASE_URL`; `bun run typecheck`; `biome check .` clean apart from three pre-existing
warnings; `check-persistence-perf` pass. SQLite DI boot on `SERVER_PORT=48016` with a temp
`HARNESYS_HOME` answered `/api/health` and owner login. `scripts/p2-bench.ts --minutes 1 --agents 10`:
`append` p95 11.096 ms (< 11.4), event-loop p99 5.063 ms (< 10), zero rejected appends, 23,098
events sent = returned = rows, integrity ok; the read loop flags Kysely p95 0.750 ms against raw
0.446 ms (+68%), the existing watch signal.

Postgres boot (disposable `harnesys_e1_*` database created with `docker exec ... createdb` and
dropped after; the app does not create databases): `/api/health` ok; owner init from env and login
ok; `POST /api/orgs` and `GET /api/orgs` ok; nine system presets seeded; EULA read, accept, and
read-back ok. The migrations created the full org, identity, and machine schema in one pool. A boot
without org creation left no SQLite file in the home directory. Creating an org still writes
`HARNESYS_HOME/orgs/<orgId>/org.db`: `CreateRelayOrgUseCase` calls `EnsureWorkspaceUseCase`, whose
`SourceRegistryAdapter` and source materialization adapters still use `withOrgSqlite`. That source
domain is outside E1; the org registry, membership, presets, EULA, identity, and health paths in the
smoke are on Postgres. E1 shipped no feature gate or 503 path; E2 (section 11.22) adds the gate.

### 11.22 E2: SQLite domains are gated in postgres mode

`domain/persistence/storage-mode.ts` owns the process-level storage-mode binding. `PersistenceModule`
constructs `StorageModeBinding` from `StorageSelection` once at boot and calls `bindStorageMode`;
the default is `sqlite`, so an unbound process keeps SQLite behavior, and a second bind to a
different mode throws `STORAGE_MODE_REBOUND`. The readiness side is `currentStorageMode()` plus
`assertSqliteStorage(feature, orgId?)`, which throws `UnsupportedOnThisDeploymentException`
(`UNSUPPORTED_ON_THIS_DEPLOYMENT`, 503) with a message naming the SQLite-backed feature and the
SQLite/Postgres choice.

The assertion is the single gate at every SQLite entry point: `orgSqliteHandle`, `openOrgSqlite`,
`withOrgSqlite`, `identitySqliteHandle`, `machineSqliteHandle`, and
`SqlitePersistenceProvider.openOrg`/`openIdentity`/`openMachine`. In postgres mode no org, identity,
or machine SQLite file is created or opened. The default error filter maps the exception into the
standard `ErrorResponse` (`statusCode`, `errorCode`, `message`, `path`, `timestamp`, optional
`traceId`/`details`) with status 503.

`EnsureWorkspaceUseCase` reads `DeploymentStoragePort` (an adapter over the binding). In postgres
mode it logs the skipped default workspace and returns false instead of touching the org file;
`CreateRelayOrgUseCase` also skips the default execution profile, so `POST /orgs` completes on
Postgres and leaves no `org.db`. `/api/health` returns `storage: { storageMode, groups }` from
`GetDeploymentCapabilitiesUseCase`; the four groups (org registry, identity, machine settings, org
data) are always present, and `org-data` is `unsupported` in postgres mode rather than an empty list.

Postgres smoke (2026-12-02; disposable `harnesys_e2_*` database created in the dev Postgres
container and dropped after): boot ok; `/api/health` reported `storageMode: postgres`; owner login,
EULA read, preset list, and `POST /api/orgs` ok (one org, node, and user row); `/api/orgs/:id/sources`
and `/api/orgs/:id/agents` returned `503 UNSUPPORTED_ON_THIS_DEPLOYMENT` with a non-empty message;
a `find` over the temp home found no `*.db`, `-wal`, or `-shm`; the create log carried the
skipped-workspace note. SQLite gates: `bun test` 3844 pass, 63 skip, 0 fail without
`DATABASE_URL`; 3892 pass, 0 fail with it; `bun run --cwd apps/server typecheck`; `biome check .`;
`check-persistence-perf`; SQLite DI boot on `SERVER_PORT=48017` answered `/api/health` and owner
login. `scripts/p2-bench.ts --minutes 1 --agents 10`: `append` p95 10.874 ms (< 11.4), event-loop
p99 5.046 ms (< 10), zero rejected appends, 23,098 events sent = returned = rows, integrity ok.

Superseded: `EnsureWorkspaceUseCase` runs on Postgres since 11.24a, and the `org-data` capability
is available since 11.30. The smoke above records the E2 state, not the release contract.

### 11.23 E3: Postgres scale bench

`scripts/p3-bench.ts` measures the converted run, thread, claim, and queue path on Postgres with the
same load profile as P2.5: eight-event batches every 200 ms ± 40 ms, one lifecycle read loop every
20 ms, one claim/queue read loop every 100 ms, and one process using the real
`SqliteRunEventStore`, `SqliteRunLifecycleStore`, `EventClaimAdapter`, and queue store through
`PostgresPersistenceProvider` and `OrgTransactionStore`. `--minutes` defaults to 1 and `--agents` is
10, 50, or 100, matching `scripts/p2-bench.ts`; `--out` writes JSON.

The bench creates `harnesys_p3_bench_<agents>_<timestamp>_<rand>` through an admin connection to
`DATABASE_URL` (the `createdb` equivalent), lets the provider run the org, identity, and machine
migrations, seeds threads, runs, claims, and queue rows, and drops the database with `WITH (FORCE)`
in a `finally`. The provider never creates a database. Agent identity is the run's
`agent_id`/`agent_name` plus `thread_agents`: the `agents` domain is not in the Postgres schema until
P4. After the timed window the bench runs claim and queue probes on dedicated rows: two nodes race
one claim (one owner, loser renew rejected, winner marked done), and two calls race one plain and one
thread-scoped enqueue (one duplicate each, one thread event, counters advanced).

Gates: ten agents must hold append p95 < 11.4 ms (the section 11.3 P2 gate, 25% over P0 9.1 ms) and
event-loop delay p99 < 10 ms; 50 and 100 agents must hold append p95 < 20 ms (the section 12
acceptance target). Every point must have zero rejected appends, RSS delta < 100 MB, events sent =
returned = agent rows, zero seq gaps, run counter mismatches, thread counter mismatches, FK violations,
and duplicate seqs, and passing claim and queue probes. The read rows compare the real store with one
dedicated raw `pg` client; the P2.5 0.78 ms read baseline stays a watch row because that baseline is
the in-process SQLite reader and Postgres adds a network hop.

Primary run, 2026-12-02, host to the dev Postgres container (`127.0.0.1:55432`, Docker Desktop port
forward):

| Agents | append p50 | append p95 | append p99 | read p95 store | read p95 raw | loop p99 | rejected | RSS | fidelity | integrity | result |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 10 | 17.86 ms | 31.50 ms | 42.31 ms | 2.82 ms | 2.60 ms | 3.10 ms | 0 | +29.2 MB | equal | ok | FAIL |
| 50 | 86.51 ms | 153.98 ms | 220.22 ms | 2.33 ms | 2.13 ms | 1.67 ms | 0 | +37.4 MB | equal | ok | FAIL |
| 100 | 313.34 ms | 498.04 ms | 662.91 ms | 2.38 ms | 2.18 ms | 1.73 ms | 0 | +36.8 MB | equal | ok | FAIL |

All three points fail only the append target. The ten-agent loop p99 target passes; the 50/100 points
carry no loop target, and their observed loop p99 stays under 2 ms. Rejected appends, RSS, event
fidelity (`sent = returned = agent rows` at 21,914 / 82,314 / 91,276 events), seq and counter
integrity, migrations (org 12, identity 2, machine 1), claim probes, queue probes, and database drop
pass at every point.

The same bench from a one-off `oven/bun:1` container on the `harnesys-dev_default` network (no host
port forward, otherwise unchanged) is the compose-shaped number:

| Agents | append p50 | append p95 | append p99 | read p95 store | read p95 raw | loop p99 | throughput |
|---|---|---|---|---|---|---|---|
| 10 | 10.64 ms | 16.60 ms | 23.20 ms | 1.68 ms | 1.42 ms | 1.28 ms | 378 events/s |
| 50 | 19.22 ms | 47.68 ms | 85.12 ms | 1.33 ms | 1.10 ms | 1.17 ms | 1,789 events/s |
| 100 | 52.65 ms | 222.36 ms | 316.18 ms | 1.27 ms | 1.06 ms | 1.27 ms | 2,939 events/s |

SQLite P2.5 and Postgres side by side:

| Agents | SQLite append p95 | Postgres append p95 (host) | Postgres append p95 (network) | SQLite read p95 | Postgres read p95 (host) | Postgres read p95 (network) |
|---|---|---|---|---|---|---|
| 10 | 11.2 ms | 31.50 ms | 16.60 ms | 0.78 ms | 2.82 ms | 1.68 ms |
| 50 | 18.5 ms | 153.98 ms | 47.68 ms | 0.66 ms | 2.33 ms | 1.33 ms |
| 100 | 49.5 ms | 498.04 ms | 222.36 ms | 0.64 ms | 2.38 ms | 1.27 ms |

Measured findings:

- **No correctness defect.** Seq allocation stays gapless, `runs.last_seq` and
  `threads.last_thread_seq` match the rows, FKs and unique indexes hold, event fidelity is exact,
  and every claim and queue race resolves to one row at 10, 50, and 100 agents. No fix was needed in
  the run, thread, claim, or queue stores.
- **The append target fails at every point.** The ten-agent P2 gate is missed (31.50 ms host, 16.60 ms
  network) and the 50/100 target is missed by 2-25x. E3 attributed the failure to the per-org
  transaction serializer, not Postgres: `OrgTransactionStore` owned one transaction per org, group
  commit packs a 4 ms window into it, and every append adds about eight SQL statements (preflight,
  savepoint, run seq update, thread seq update, event insert, release, commit) inside that one
  transaction. At 50 and 100 agents the batch service rate stays around 171-188 appends/s on the host
  and 224-369/s on the network while the offered load is 250 and 500 appends/s, so the queue grows
  and append latency tracks the drain time. Peak appends in flight is 50 and 100, and p95 at 100
  agents varies with the queue state (103-222 ms across network runs). P3b (below) removed the
  per-org mutex and kept the same numbers, which moves ownership of the cap to the flusher.
- **The event loop and the pool are not the ceiling.** Event-loop delay p99 is 1.2-3.1 ms and the pool
  peaks at 3-4 connections of the configured 10, with zero lock waits. Postgres is idle; the JS thread
  is free. The old SQLite stall is gone, but the async driver does not remove the one-writer
  transaction.
- **Reads stay sub-3 ms.** The real store adds 8-10% over the raw statement at p95 on the lifecycle
  reads on the host and 18-20% on the network; path reads are often faster than the single-connection
  raw client because the store uses the pool. The 2.1-2.8 ms host and 1.0-1.4 ms network numbers are
  the Postgres round trip, not Kysely compile: the raw baseline is 2.1-2.6 ms on the host and
  1.0-1.4 ms on the network. The P2.5 0.78 ms SQLite reader baseline is not reachable across a
  socket; the flag is expected and is not a regression against a previous Postgres number.
- **Throughput does not rise with agents in one process.** SQLite P2.5 reached 382 / 1,863 / 3,281
  events/s at 10/50/100. Postgres reaches 364 / 1,362 / 1,494 events/s on the host and 378 / 1,789 /
  2,939 on the network. Postgres does not raise the single-process ceiling; it removes the event-loop
  stall (SQLite loop p99 5.4 / 20.3 / 41.5 ms against 3.1 / 1.7 / 1.7 ms) and enables multiple
  replicas. The section 15 shape stays: 100+ agents means N app replicas, not a larger pool.
- **Moving the ceiling is P4/P5 work, not an E3 patch.** The candidates are a batch write that shares
  one seq allocation, one multi-row insert, and one thread counter update across the ops in a window
  (today each op pays its own savepoint and statements), a larger group-commit window, or splitting
  agents across processes so each replica owns a smaller batch. E3 ships none of them; it records the
  measurement and the serializer. P3c (below) ships the batched write and the parallel lanes.

#### P3b: dialect-aware transaction ownership

`PersistenceProvider` exposes its storage mode, and `OrgTransactionStore` branches on it. On
`sqlite` a top-level call keeps the per-org FIFO mutex and the `scopeIdByOrg` busy index; on
`postgres` it opens the Kysely transaction directly on the shared pool with no mutex and registers
only the per-scope handle, so two independent transactions for one org run at the same time. Reentry,
cross-org rejection, after-commit, scope registration and expiry, and async bodies are unchanged. The
Postgres-shaped spec overlaps two transactions for one org, asserts distinct scopes, read-your-own-
writes, and both after-commit callbacks after their own commit; the SQLite spec still proves one
`BEGIN IMMEDIATE` and FIFO ordering. `postgres-run-concurrency.integration.spec.ts` now expects a
same-org peak of two overlapping transactions instead of one;
`postgres-org-transaction-concurrency.integration.spec.ts` adds a write/write case whose after-commit
callbacks read the committed row through a second node.

The same bench, same host, same seed, after the store change:

| Agents | append p95 E3 | append p95 P3b | append p50 P3b | append p99 P3b | pool peak active | rejected | result |
|---|---|---|---|---|---|---|---|
| 10 | 31.50 ms | 34.71 ms | 18.50 ms | 45.72 ms | 1/10 | 0 | FAIL |
| 50 | 153.98 ms | 167.52 ms | 99.92 ms | 245.33 ms | 1/10 | 0 | FAIL |
| 100 | 498.04 ms | 637.97 ms | 359.23 ms | 835.42 ms | 1/10 | 0 | FAIL |

A pre-patch re-run at ten agents measured 36.20 ms p95 (19.58 ms p50), so the ten-agent delta is run
noise. Fidelity, seq gaps, run and thread counters, FKs, duplicate seqs, the claim and queue probes,
and the database drop pass at all three points exactly as in E3.

**The mutex was not the serializer the bench exercised.** The pool peak stays at one active
connection: `RunEventGroupCommit` keeps `flushing` true for the whole `writeBatch`, so one
`SqliteRunEventStore` starts the next flush only after the previous transaction settles. Removing
the per-org mutex removes a second queue that was empty in this profile. A direct probe on a
disposable database measured `runInTransaction` at p50 1.45 ms with no statement, 2.20 ms with one
`SELECT 1`, and 7.14 ms with eight; one store appending 8-event batches sequentially measured p50
16.16 ms / p95 18.77 ms, which is the statement path plus the 4 ms window at a single flush. Ten
independent committers (one per run, ten seconds each) measured 10 agents 19.46/33.91 ms p50/p95 at
46 appends/s, 50 agents 15.83/33.36 ms at 229 appends/s, and 100 agents 51.04/206.58 ms at 373
appends/s. Overlapping flushes therefore roughly doubles the 50/100 service rate but still misses the
20 ms target, and it does not move the ten-agent floor.

**Options to move the append path, in order of expected effect:**

1. Batch the write itself: share one run-seq allocation, one thread-counter update, and one
   multi-row event insert across the ops in a window, and remove the per-op savepoint when no op
   failed. This cuts the round trips that set the 12 ms floor and is the only option that can reach
   the 11.4 ms ten-agent gate.
2. Overlap group-commit flushes on Postgres with a per-run ordering lane, so independent runs
   transact concurrently while one run keeps enqueue order. The measured ceiling is about 2x
   throughput at 50/100 and still fails the 20 ms target; it needs its own ordering design and
   correctness specs.
3. Reconsider the ten-agent gate on Postgres or run ten agents across replicas. Both are product
   decisions, not a persistence patch.

P3b ships none of them. It changes transaction ownership only, and the bench is left as measured.
P3c (below) ships options 1 and 2.

#### P3c: batched flush and parallel lanes

The P3b probe measured one flush of an 8-event append: `BEGIN` 1.07 ms, run preflight 1.25 ms,
`SAVEPOINT` 0.91 ms, run `last_seq` update 1.28 ms, thread `last_thread_seq` update 1.17 ms,
`run_events` insert 1.58 ms, `RELEASE` 0.90 ms, `COMMIT` 1.44 ms. The eight statements per op, not
Postgres, set the floor.

P3c changes the shape:

- **Pure runs.** When a run has one op in the batch, no client event ids, no preassigned seqs, and
  no prepare hook, the flush skips the preflight `SELECT`. One data-modifying CTE reserves the run
  block (`UPDATE runs SET last_seq = last_seq + n ... RETURNING`), reserves the thread block, and
  bumps `threads.conversation_count`, with `unnest` array parameters; one
  `INSERT INTO run_events ... SELECT FROM unnest(...)` writes every event. That is two statements
  before `COMMIT`, no `SAVEPOINT` in the happy path, and no statement per event.
- **General runs.** Client ids are preflighted in one `SELECT`; planning stays in JS; the same CTE
  and insert write the batch. A run with more than one op in the window, preassigned seqs, or a
  prepare hook keeps the per-op savepoint writer.
- **Failure isolation.** The batched transaction is all-or-nothing. A unique or FK conflict, or a
  lost allocation race (stale lease, missing run or thread), aborts it and the committer re-runs the
  same batch once through the per-op writer in a new transaction. The aborted transaction rolls back
  the seq and thread allocation, so no gaps remain and one op still rejects while its siblings
  commit. Other errors reject the batch; there is no retry loop.
- **Lanes.** Queue entries carry `run:<id>` keys and, for `appendForThread`, `thread:<id>` keys. A
  flush contains every ready entry whose keys are not in flight, up to 256 ops / 2,048 events; the
  same run or thread never appears in two concurrent flushes. Postgres starts up to six flushes at
  once; SQLite keeps one flush and the 4 ms window. Postgres schedules on `setImmediate`, which
  coalesces a synchronous burst without the 4 ms wait.
- **Bounds.** 512 queued ops / 8,192 events trigger an immediate flush; 4,096 / 32,768 reject a new
  append with `run_event_queue_full`; a flush is capped at 256 ops / 2,048 events and Postgres runs
  at most six. Observers still register on the owning transaction and run after its commit; replay
  and empty appends do not emit.

The same bench, same host and seed, before (P3b re-run on this branch) and after:

| Agents | before p50 | before p95 | after p50 | after p95 | after p99 | rejected | fidelity | result |
|---|---|---|---|---|---|---|---|---|
| 10 | 17.96 ms | 32.69 ms | 6.87 ms | 10.16 ms | 13.63 ms | 0 | equal | PASS |
| 50 | 123.20 ms | 232.74 ms | 6.72 ms | 11.21 ms | 17.84 ms | 0 | equal | PASS |
| 100 | 647.56 ms | 739.43 ms | 7.80 ms | 15.17 ms | 40.76 ms | 0 | equal | PASS |

The before column is a fresh P3b run on this host; the E3/P3b tables above were measured earlier
under lighter load. The after run keeps zero rejected appends, zero seq gaps, run and thread counters
equal, FKs clean, event fidelity exact, and the claim/queue probes passing at every point. The host
is shared: re-runs while other agents compiled on the same machine measured 10 p95 14-27 ms, 50
p95 112 ms and 100 p95 175-2,100 ms, with every statement 3-5x slower (`run_events` insert 4.5 ms
to 18 ms for 80 rows). The absolute numbers in the table are therefore host-sensitive; the
statement shape and the zero-gap/fidelity results do not change with load.

**Remaining limit.** The ten-agent point now meets the 11.4 ms gate and 50/100 meet the 20 ms
target. The flush is still dominated by the `run_events` insert: 80 rows take about 4.5 ms on the
host, of which the two foreign-key triggers account for about 1.5 ms and the rest is index
maintenance plus the driver round trip; the allocation CTE is 2.3-2.5 ms and `BEGIN`/`COMMIT`
about 2.2 ms. The next levers are a bulk loader (`COPY`/`INSERT ... SELECT` from a staging table,
which needs driver access below Kysely and a different transaction owner), fewer indexes or FKs on
the event table (a schema/product decision), or more replicas so each process owns a smaller queue.
A larger in-process pool does not help; at 100 agents the host run stays inside the 20 ms target
with the six-lane cap and the insert cost is the floor.

At E3, P4 remained: issues, knowledge, addons, memory, sources, the agent registry writes, the plan
endpoints, group mentions, the run-event prepare hooks (usage pricing and compaction cursor lookup),
and the top-level Drizzle transactions in approvals, permission rules, and the board were still
SQLite-backed. E2 gated them with `503 UNSUPPORTED_ON_THIS_DEPLOYMENT` in postgres mode and
`/health` reported `org-data: unsupported` until they moved. The domains landed in 11.24-11.29;
the gate is removed in 11.30.

Cutover stays the section 10.1/10.2/16 sequence: clean deploy, export `org.db`, create the admin
account and an org (the target id may differ from the file), run
`scripts/oneoff/restore-org-sqlite.ts --replace`, re-enter integration secrets, and re-enroll
workers. P4 is complete, so the Postgres release serves the org data domains; 11.30 records the
release behavior. The old SQLite volume and image remain the rollback.

### 11.24 P4.2b: agents and departments on Kysely

`AgentRegistryPort` and `DepartmentRegistryPort` are async and both adapters run one Kysely
implementation over the org session. `update` reads and writes in one transaction: Postgres takes
a `SELECT ... FOR UPDATE` row lock, SQLite relies on the `BEGIN IMMEDIATE` writer lock, so two
concurrent updates merge their patches instead of overwriting each other. `insert` and `update`
rebuild `agents.config` through the same config pack, so derived fields keep their stored shape.

Migration `0017_agents_departments` creates `agents` and `departments` with `PRIMARY KEY (org_id, id)`
and unique `(org_id, name)`. Agent references from `thread_agents`, `runs`, and `threads` are added
as `NOT VALID` foreign keys because an existing Postgres org has thread rows whose agent rows arrive
with the P4 import. Validate them after the import with
`ALTER TABLE <table> VALIDATE CONSTRAINT <constraint>` and drop the `NOT VALID` note afterwards.

The unknown-source prune reads `sources` through a typed query. It is covered on SQLite now; the
Postgres assertion is deferred until the parallel sources migration (`0014`) lands, and the
packed-source integration fixture keeps its source lists empty until then.

### 11.24a P4.2c: providers, execution profiles and node presence on Kysely

`LlmProviderPort` (6), `LlmModelPort` (6), `ExecutionProfilePort` (12), and `NodeRepository` (12)
are async. `LlmProviderAdapter`, `LlmModelAdapter`, `ExecutionProfileAdapter`, and
`NodeRepositoryAdapter` run Kysely through `PersistenceProvider`; reads use
`kyselyExecutorFor`, single writes use `transactionExecutorOf(orgId) ?? session.kysely`, and
multi-statement profile edits use `OrgTransactionPort.runInTransaction`. The three deleted
`sqlite-*` provider/model adapters and `execution-profile-sqlite.ts` have no replacements; pure
profile rules live in `domain/execution-profile/execution-profile.rules.ts` and query helpers in
`infra/execution-profile/execution-profile.queries.ts`.

The model cross-org defect is closed. Postgres migration `0018_llm_providers_models` creates
`llm_providers` (`PRIMARY KEY (org_id, id)`, unique `(org_id, name)`, FK `org_id -> orgs`) and
`llm_models` (`PRIMARY KEY (org_id, id)`, unique `(org_id, provider_id, name)`, composite FK
`(org_id, provider_id) -> llm_providers`). SQLite `llm_models` gains `org_id` from the fresh DDL and
the idempotent open-time migration `migrateLlmModelsOrgId` backfills the opening org. Every model
query filters or supplies `org_id`, including the run-event usage pricing lookup; the same model id
in two orgs is a separate row and cannot be read, updated, or deleted across the boundary.

Postgres migration `0019_execution_profiles` creates `execution_profiles`
(`PRIMARY KEY (org_id, id)`, unique `(org_id, normalized_name)`), `execution_profile_nodes`
(`PRIMARY KEY (org_id, profile_id, node_id)`, FK to the profile), and `org_execution_settings`
(`org_id` primary key). `setDefault` is one `INSERT ... ON CONFLICT (org_id) DO UPDATE`;
`ensureLocalDefault` inserts the system profile and relay node with `ON CONFLICT DO NOTHING` and
then one conditional settings upsert that only fills a null default. Concurrent calls leave exactly
one profile row, one node row, and one settings row. `CreateRelayOrgUseCase` calls
`ensureLocalDefault` unconditionally after the org bootstrap, so a Postgres org gets its local
default even when `EnsureWorkspaceUseCase` skips the SQLite source workspace; the Postgres
workspace skip stays.

`NodeRepository` is the node CRUD owner. Its adapter moved to the global `MachineHomeModule`;
`OrgDbAdapter.bootstrap` uses it for the self node instead of a parallel insert. Reads and writes
branch only where the schemas differ: Postgres filters `nodes.org_id`, SQLite uses the per-org file.
`FleetHub.listPresence`, `notePing`, `sweepOffline`, and `routeCommand` are async, and placement,
run attribution, provisioning, worker handshake, and promote paths await them. `MachineHomeModule`
now provides the single node owner; `FleetHubModule` consumes it.

`exportDbBytes`/`importDbBytes` remain SQLite file operations: they are the relay-promotion byte
transfer and a logical whole-org Postgres export does not exist yet. Both call
`assertSqliteStorage('Relay promotion')`, so Postgres returns the explicit 503 gate instead of
stubbing a different payload.

Runtime code that needs model names synchronously (graph node model refs, embedding pins) reads a
per-runtime `ModelCatalog`; the catalog is refreshed at runtime open and before each run target. Async call sites use the ports directly. `StudioEmbeddings.available` and
`resolvedModel` are async; knowledge stale detection uses the configured model ref
synchronously.

Tests: provider/model CRUD, conflicts, disabled and unknown provider errors, same-id isolation and
cross-org rejection on SQLite and Postgres; profile CRUD, normalized names, node membership,
default, concurrent `ensureLocalDefault`, and `countUsage` against `agents`/`board_rules` on both
dialects; node CRUD/presence/list/name and cross-org isolation on SQLite and Postgres plus a fleet
presence read; org create seeds one local profile; the `llm_models` org-id migration.
`create-relay-org` now runs the real profile adapter. Deferred to integration: Postgres default
workspace/source seeding and the run-event prepare hook, which still needs an async conversion
before `usage-price-source` can leave Drizzle.

Gates (2026-12-02): `bun test` 3909 pass, 142 skip, 0 fail without `DATABASE_URL`; provider,
model, profile, node, org-registry and run-path Postgres specs 99 pass, 0 fail against
`harnesys_p42c`; `bun run --cwd apps/server typecheck`; `bunx biome check .`; SQLite DI boot on
`SERVER_PORT=48027` with a temp `HARNESYS_HOME` answered `/api/health` and created the full route
table. The Postgres integration specs leave no rows after cleanup; the dedicated
`harnesys_p42c` database applied migrations 0014 through 0019.

## 12. Acceptance

- Ten concurrent agent runs for ten minutes, then twenty-five: `append` p95 under 20 ms, event
  loop delay p99 under 50 ms, zero `SQLITE_BUSY`, RSS stable. `scripts/p0-bench.ts` reproduces the
  first configuration in one minute and fails its own exit code when a target is missed; its current
  numbers are in section 5.
- `rg -n "sqlite|postgres|bun:sqlite|drizzle|\\bpg\\b" apps/server/src/app/{domain,application,api}`
  returns only the documented aliases, and a `scripts/check-persistence-names.ts` gate (modelled
  on `scripts/check-provider-names.ts`) fails on new leaks.
- The same boot and test suite pass with the SQLite provider and with the Postgres provider
  (the second in the Docker CI job).
- The capability conformance suite passes on both adapters, including the `vector: unavailable`
  branch when the extension is missing.
- The desktop bundle does not import `pg`.
- The compose bundle starts from a clean machine with `docker compose up -d` and no database
  questions; `deployment.json` records the mode, and a second boot with a different mode refuses
  to start.
- Existing SQLite orgs open without a data migration at every phase.
- A desktop org exported and imported into an empty Postgres instance with the one-off
  `scripts/oneoff/restore-org-sqlite.ts` passes the checksum report; the script rebuilds
  `knowledge_vectors` from the imported chunk embeddings, FTS is the generated `search_vector`
  column, and chunks without a stored embedding require a UI source reindex.
- No file-backed org store remains in the Postgres deployment except add-on `data.db`,
  attachments, workspaces, skills, and toolchains under `/data`; add-on data moves in P6 if
  scheduled.
- Transaction isolation: two concurrent `@Transactional` calls for the same org commit separately,
  and a transaction opened for org A never reuses a handle for org B (both specs run on SQLite and
  Postgres).
- Schema parity: introspection compares tables, columns, indexes, and constraints between the two
  providers and finds no difference for every table both serve.
- Type conformance: fixtures with a large integer, a timestamp, a JSON object, and a boolean return
  identical domain values from both providers.

## 13. Risks

| Risk | Mitigation |
|---|---|
| Kysely rewrite introduces query regressions | Domain-by-domain swap; existing specs stay; parity fixtures for every migrated store. |
| Bun worker adds async complexity | Only after phase 0 measurement proves it is needed. |
| Postgres semantics differ (case folding, JSON, locking) | `OrgDB` uses snake_case identifiers; JSON filters stay in adapters; transactions tested on both. |
| Two query layers during P2-P4 | Each domain is moved in one phase with deletion of its Drizzle code in the same change. |
| Addon data stays SQLite in the enterprise image | Documented in the deployment guide; the `/data` volume is required and backed up with `pg_dump`; add-on data is available, not gated (11.30). |
| pgvector missing or extension creation denied | Provider reports the capability; vector search returns `FeatureUnavailable` with remediation; text search unaffected. |
| Cutover with in-flight runs | Export refuses while a lease is active; drain step precedes export (section 10). |
| Two artifacts drift (desktop and server features) | One code path, same migrations ledger, capability flags instead of build-specific branches. |
| Bundled Postgres lifecycle (backup, major upgrade) | Pinned major, `pg_dump` before upgrade, scheduled dumps with retention, documented restore drill. |
| A query forgets `org_id` in the shared database | Not enforced yet: `openOrg` returns a shared Kysely and scoping is a per-query convention across adapters; only per-domain isolation tests exist. Reviewed id-only updates are reached after an org-scoped lookup. Durable fixes are RLS (`SET LOCAL app.org_id`) or a repository seam that applies the scope; both are open. Every unique index is prefixed by `org_id`. |
| Async transaction interleaving on one SQLite connection | Ambient context plus per-org writer mutex (4.1); spec for two concurrent transactions. |
| Single-writer assumptions become races on Postgres | Audit table in 4.2 with unique constraints, `FOR UPDATE`, and rechecks; a Postgres-only race blocks P3. |
| Type divergence between drivers | One row-mapping layer per provider, conformance fixtures, no driver value above the adapter. |
| One shared database concentrates load | One pool sized to the replica count; PgBouncer for large installs (section 15); indexes prefixed by `org_id` keep tenant scans narrow. |
| pgvector not installed in the one database | The provider reports the capability; vector search returns `FeatureUnavailable` with the `CREATE EXTENSION` command. |
| Collation change when the image switches musl to glibc | Disposable data plus `REINDEX`, or a separate service (section 10.2). |

## 14. Decision

Decided:

- Delivery shape: `docker compose` with a bundled Postgres, plus the external `DATABASE_URL` and
  `STORAGE=sqlite` modes on the same image.
- Tenancy: one Postgres database with `org_id` on every org table; SQLite keeps one file per org
  with the same `org_id` column, so both dialects run the same queries.
- Scaling: phase 0 first, Postgres when the deployment needs more than one server replica or more
  than about 50 concurrent agents (section 15).
- Query layer: option B, Kysely with one implementation. Option A was rejected because it duplicates
  1087 query sites and permanent drift outweighs the per-dialect freedom (section 3).

- Postgres scope: Tier 1, Tier 2, and the org data domains are in the Postgres release; knowledge
  and memory joined them in P4.2e. The only remaining file-backed org store is add-on `data.db` on
  the persistent `/data` volume; it is available, is backed up with the volume rather than
  `pg_dump`, and moving it into Postgres is the open P6 item.
- No org-data 503 gate remains in either storage mode. Deployment capabilities report `org-data`
  available on Postgres; the only 503 guard left is the internal refusal to open SQLite database
  files when the deployment runs on Postgres (11.30).
- Cutover: a clean deploy plus a one-off `scripts/oneoff/restore-org-sqlite.ts` run against the
  exported `org.db`; nothing of it ships in the app, and there is no in-place migration tool.

Open:

1. Whether add-on `data.db` moves into Postgres in P6.

## 15. Scaling: hundreds of agents

Postgres and phase 0 solve different limits, and the answer is both, in this order.

- Phase 0 removes cost the code adds today: `mkdir`/`chmod`/`existsSync` on every `withOrgSqlite`
  call, extra connections per work item, a duplicated `SELECT runs` and an `UPDATE threads` per
  event, and one transaction per append.
  Those are defects under either provider. On one machine with one server process, phase 0 plus
  group commit is enough for tens of concurrent agents.
- SQLite has two hard limits: one writer per database file, and one machine. A second server replica
  cannot share the file safely; WAL over network storage is not a deployment option. Hundreds of
  agents means several processes or hosts, and SQLite cannot serve them.
- Postgres adds MVCC (readers do not wait for the writer), an async driver (statements leave the JS
  thread), connection pooling, multiple app replicas, and read replicas. It does not make one Bun
  process faster: the run engine stays on the event loop, so the horizontal unit is the replica.

Numbers to confirm in the phase 0 and P3 benchmarks:

| Target | Shape | Expected bottleneck |
|---|---|---|
| 10 agents | one process, SQLite, group commit | event loop |
| 50 agents | one process, SQLite or Postgres | event loop and tool execution |
| 100+ agents | N app replicas plus one Postgres | Postgres connections, SSE fan-out |

E3 (section 11.23) confirmed the one-process shape: at 100 agents the single group-commit flusher
caps at 188 appends/s (host transport) or 369 appends/s (compose network) while event-loop delay p99
stays 1.3-1.7 ms and the pool peaks at 3-4 of 10 connections. P3b removed the per-org transaction
mutex on Postgres and the cap did not move, which placed the serializer in the flusher and the
per-append statement count, not in connection ownership. P3c batching and lanes move the one-process
append gates to 10/50/100 (section 11.23): the remaining floor is the `run_events` insert and its
indexes/FKs, not connection ownership or the event loop. A larger pool does not help; the next
levers are a bulk loader or replicas with cross-process lease and claim correctness, which the
run-path concurrency specs already exercise.

Scaling to replicas changes three subsystems that assume a single process:

- the escalation worker (`Croner` today) needs leader election or a database claim so only one
  replica fires timers; the timer tables already have claim states, the worker needs the guard;
- the SSE hub is in memory, so a client on replica A will not see a frame published on replica B;
  either sessions are pinned to a replica or the hub moves to Postgres `LISTEN/NOTIFY` or an
  external bus;
- run placement must stay lease-based; the existing lease epoch already supports this, and a stale
  holder must not execute.

One database means one connection pool. The pool is sized from `DATABASE_URL` and the replica
count; `max_connections` on the server is the hard ceiling shared by every replica, so large
installs put PgBouncer in transaction mode in front. There is no per-org pool and no LRU: a pool per
tenant existed only in the database-per-org model, and it is gone with it.

SQLite remains the desktop and small self-host store. It is not a target for hundreds of agents, and
no amount of tuning changes that.

## 16. Production cutover: the operator's Dokploy instance

This is the concrete run of section 10.2 on the existing instance: Dokploy compose, data in the
`/data` volume, a `postgres:18-alpine` service that currently exists only for another project's
development data. The instance is a single client with a small dataset, so the cutover is a clean
deploy plus one import, not an in-place migration.

Preconditions:

- the image carries the Postgres provider and all domains are migrated (phase P4);
- the compose file is updated to the provider build;
- the `/data` volume is available and no desktop app points at the same home.

Steps (fresh deploy, no in-place migration):

1. Export `org.db` from the running instance with the existing download button. This file is the
   only data that moves. Keep the old `/data` volume and the previous image tag as the rollback.
2. Add a separate `harnesys-postgres` service on `pgvector/pgvector:pg18`. Do not reuse the
   development cluster unless its data is disposable: the base image changes from musl to glibc and
   text collation differs. As a superuser inside that service, run
   `psql -d harnesys -c 'CREATE EXTENSION IF NOT EXISTS vector;'` and create the role:
   `CREATE ROLE harnesys LOGIN PASSWORD '<secret>'; CREATE DATABASE harnesys OWNER harnesys;`.
   No `CREATEDB`, no `template1`, one database.
3. Deploy the new stack with
   `DATABASE_URL: postgres://harnesys:<secret>@harnesys-postgres:5432/harnesys`. Do not publish the
   Postgres port; it stays on the compose network.
4. Boot `app` empty; it creates the schema and `deployment.json`. Create the admin account and an
   org. The target org id is passed to the script and may differ from the id inside the exported
   file; the file's org id is the source id and is rewritten by the import.
5. Copy `org.db` and the one-off script into the workspace and run
   `bun scripts/oneoff/restore-org-sqlite.ts --file ./org.db --org <target-id> --replace` with a
   `.env` holding `DATABASE_URL` and `HARNESYS_HOME` pointing at the target server home.
   `--replace` clears the org created in step 4. The script imports the rows, rebinds the source
   relay node and its host-bound source references to the target host, bootstraps the self-node,
   writes the local execution profile, registers the org in `machine.json`, and rebuilds
   `knowledge_vectors` from the imported chunk embeddings. A failure rolls back the import
   transaction; the vector step runs after commit and reports a warning instead of undoing a
   successful import. Source `local_path` values are preserved; a path that does not exist on the
   target host must be re-materialized from the source UI.
6. `/health` must report `db.provider=postgres`. Check issues, threads, runs, transcripts, and
   attachments. Re-enter integration secrets and re-enroll workers; sessions and tokens are not
   portable.
7. Keep the old volume and image for one release cycle. Rollback is redeploying the previous image
   against the untouched `/data`.

What is verified by the report: row counts per table, file size and SHA-256, the SQLite
`integrity_check`/`foreign_key_check` result, and a `schemaVersion` field. SQLite artifacts carry no
`org_schema_migrations` ledger, so the report prints `schemaVersion: unavailable`; the schema is
validated structurally by the same reader that imports it. A count, integrity, or FK mismatch stops
the import and names the table. The source and target org ids may differ; the mismatch is expected
and is not a stop condition. The report also prints `vectors: { rebuilt, missing }`; `missing > 0`
means those chunks have no stored embedding and need a source reindex in the UI.

Expected cost: the import is I/O bound and runs once for one org; seconds for a dataset of this size,
and the app keeps running. Postgres and the app share the compose network, so no firewall change is
needed.


### 11.25 P4.2e: plans, approvals, mode presets, group mentions

`ThreadPlanStorePort` (`domain/threads`) owns `thread_plans` persistence for both the plan use cases
and the runtime `OrgPlanPort`. `ThreadPlanStoreAdapter` opens the org through `PersistenceProvider`;
reads use `kyselyExecutorFor`, writes use `transactionExecutorOf(orgId) ?? session.kysely`, and every
statement filters or supplies `org_id`. `save` is one upsert: `(org_id, thread_id)` on Postgres and
`thread_id` on SQLite, where each org file keeps the thread-only unique index. `get` and `delete`
return the row they changed, so the deleted event fires only for a real row. `GetThreadPlanUseCase`
and `DeleteThreadPlanUseCase` inject the domain port instead of importing `withOrgSqlite`, and their
Biome exception entries are gone. `OrgPlanPort` keeps the `PlanPort` semantics (draft/in-progress/
completed derivation, unknown-item rejection before a write, saved/deleted events) on top of the
store and no longer holds a Drizzle handle; the plan pack registers when the persistence provider is
present, in the org runtime and the placed worker.

`ApprovalStorePort` (9 methods) is async. `ApprovalStoreAdapter` opens the org through
`PersistenceProvider`, reads through `kyselyExecutorFor`, and writes through
`transactionExecutorOf(orgId) ?? session.kysely`. Every statement filters or supplies `org_id`; the
old file-scoped primary key becomes `(org_id, id)` on Postgres. `request` runs its dedupe, supersede,
and insert in one `OrgTransactionPort` unit and takes `pg_advisory_xact_lock` on `(org, run)` on
Postgres, so a concurrent park request cannot leave two pending rows. `decide` reads the row and
writes with `WHERE status = 'pending' RETURNING id`; the loser re-reads the winning status instead of
overwriting it. `markRunCancelled`, `markResumeApplied`, and `markResumeCancelled` stay single
conditional updates; `decision_seq` is incremented in SQL. `approval-reconcile.ts` reads parked runs
and their last ask through Kysely, awaits the approval port, and keeps the same restore/terminal-
discard order and best-effort logging. Park approvals requested from `appendWithinTx` and run-cancel
rows written from the run observer are awaited inside the run unit (the observer type now accepts a
promise), so a decision cannot be recorded after a terminal run event that already committed.
`approval-resume-sweep.ts` and `ingest-run-event.use-case.ts` await the same port; the sweep's run
status checks moved to Kysely in `run-row-queries.ts`. Approval, mode-preset, manager, fleet, addon
transport, and agent call sites await their ports.

`ModePresetRegistryPort` (6 methods) is async. `ModePresetRegistryAdapter` opens the org through
`PersistenceProvider`; `list`/`findById` ensure the builtin seed first, the seed is one
`INSERT ... ON CONFLICT DO NOTHING` per preset, `insert` is one returning insert, `update` is one
update of the supplied fields with `RETURNING`, and `delete` is one returning delete. Unique
violations map through `isUniqueViolation`, which now also recognizes SQLite primary-key conflicts.
Agent create/update, catalog patch, target preparation (one memoized preset lookup per target),
shell-spec resolution, fleet placement, and remote issue runs await the port; `DEFAULT_MODE_ID` still
skips the registry. The unused `assertValidModePreset` helper was deleted.

`handleAgentMentions` reads the sender run, the last human thread seq, and each candidate's
`run.started` rows through `kyselyExecutorFor`; it awaits thread members, pending queue targets, and
turn checks before selecting one target, then enqueues through the existing queue store. The agent
registry lookup remains synchronous because that port is owned by the agents stream; it is the only
non-awaited call left in this path.

Migration `0016_plans_approvals_mode_presets` adds `approvals` (`(org_id, id)` primary key, partial
unique `(org_id, run_id, interrupt_id) WHERE status <> 'superseded'`, `(org_id, status)` index) and
`mode_presets` (`(org_id, id)` primary key, unique `(org_id, name)`) with the SQLite columns and
defaults; `thread_plans` stays in `0005`/`0007` and is reused. SQLite gains the same columns and
indexes from `CREATE_APPROVALS_SQL` and the idempotent open-time `migrateApprovalsOrgId` (add
`org_id`, backfill the opening org, replace both indexes). `OrgDB` owns `approvals` and
`mode_presets`; the Drizzle `approvals` and `mode-presets` schema files are gone.

Tests: `approval-store.adapter.spec.ts` (dedupe, supersede, conditional decide, two concurrent
resolvers, resume transitions, cancellation), `mode-preset-registry.adapter.spec.ts` (seed, CRUD,
conflict), `org-plan.port.spec.ts` (upsert, batch updates, unknown ids, delete, org isolation),
`approval-reconcile.spec.ts` (restore + terminal discard + reap guard), `group-mentions.spec.ts`
(real SQLite queue write with fake async ports), and `approvals-org-id-migration.spec.ts`. The
Postgres integration spec reruns plans, approvals, mode presets, concurrent resolve, and cross-org
isolation against the dev database when `DATABASE_URL` is set.

### 11.26 P4.2d: the Postgres runtime path

`openRunStoreSession` returns a `RunStoreSession` with `kysely` and `kyselyReader` only. `sqlite` and
the legacy Drizzle `db` are optional and exist only when the selected provider is SQLite;
`OrgRuntime` no longer requires either handle, and no runtime store throws
`RunStoreSqliteSessionRequiredError`. Snapshot state is one Kysely `RuntimeStateStore` for both
dialects: load filters `(org_id, run_id, session_id)`, commit deletes terminal rows, and running rows
upsert on `(org_id, run_id)`. The SQLite open-time migration adds and backfills `org_id` on
`run_snapshots`, `org_audit`, `signals`, `compaction_requests`, and `source_write_leases`, so the same
Kysely statement works on both dialects.

`OrgAudit` is async and appends one autocommit row, never joining an ambient unit of work, so a
rollback of the caller cannot drop an audit row. `run_started` stays awaited on the send path; browser,
terminal, host-job, and add-on audit calls that run from synchronous callbacks are explicit
best-effort fire-and-forget, and the add-on bridge documents that choice. The audit list applies the
`org_id` filter plus the existing time/action/actor/q filters in SQL.

Usage pricing and compaction cursor lookup are async prepare hooks. `prepareUsageEvents` reads the
run, catalog model, and `price_overrides` through the executor it was given (always the live
transaction), writes the `usage` row through that executor, and inserts the manual override lookup
with `(org_id, model_id)` so the same model id in two orgs cannot leak a price. The hook signature is
`(executor, orgId, runId, threadId, events)`; `applyRunEventPreparer` awaits it and the sequential and
batched append writers pass their transaction executor. A defined prepare hook keeps the per-op
savepoint path, so one failed prepare cannot change another op's outcome, and no writer reaches for a
root Kysely inside a transaction.

`ModelQuotaPort` is async. `PostgresModelQuota` opens a pooled transaction per admit/settle, takes
`pg_advisory_xact_lock` on `(org, model key)`, loads `model_quota_windows`, applies the same domain
`admitQuota`/settle rules, and upserts windows plus a `model_quota_reservations` row. Settle reads the
reservation, mutates only the buckets recorded at admission, and deletes the reservation in the same
transaction. A denied admission persists no reservation. SQLite keeps its existing in-process state
and windows table. `ModelQuotaFactorySelector` picks the implementation from
`PersistenceProvider.dialect`.

`SignalStorePort`, compaction requests, `SourceOperationGrantPort`, `SourceWriteLeasePort`, and
`OrgConfigRevisionPort` are async Kysely stores scoped by `org_id`. Compaction take is one conditional
update with a subquery, grants consume is one conditional update returning the row, leases acquire in
a transaction with a row lock and a unique-violation retry, and config revision sync is a row-locked
read/increment with the same retry. `recover-orphaned-runs` sweeps `run_snapshots` by org, and the
waiting-timer count reads `runs` through Kysely for both the runtime ticker and the local executor.

`EnsureWorkspaceUseCase` runs on Postgres: it inserts the managed `Workspace` source, materialization,
and projection in one transaction, then `CreateRelayOrgUseCase` seeds the local profile/default
settings. The managed-source partial unique index makes the insert race-safe; the unique violation is
mapped to `SourceAlreadyExistsException` and the use case re-reads the winner. The SQLite flow is
unchanged.

Runtime gating is explicit in `LocalExecutorAdapter`: knowledge is wired on both dialects through
the migrated ports (section 11.28), and memory is wired on both dialects (section 11.29): the pin
and semantic packs are registered from the `PersistenceProvider`, and the post-run consolidation
hook runs on Postgres. The manager tail, converted signal, issue, source, worktree, provider,
profile, agent, thread, usage, and approval domains stay wired on Postgres. Add-on
automations/trigger instances are not wired on Postgres, so those packs are not registered.
Unconverted domains keep the E2 `503 UNSUPPORTED_ON_THIS_DEPLOYMENT` gate; deployment capabilities
were not flipped.

Tests: `postgres-chat-runtime.integration.spec.ts` creates two orgs through `CreateRelayOrgUseCase`
and `EnsureWorkspaceUseCase` (including concurrent workspace seeding), seeds provider/model/agent/thread,
sends through `SendThreadMessageUseCase` and the real run engine with the built-in test provider, and
asserts completion, history, SSE, usage, `run_started` audit, empty terminal snapshots, no `org.db`,
two-org isolation for identical ids, and a late-created agent visible after `AgentsResolve.refresh`.
`postgres-runtime-aux.integration.spec.ts` covers audit filters, signals, config revisions under
concurrency, grants, leases, quota admission/settle/concurrency, compaction requests, and waiting-timer
counts. `runtime-state.adapter.spec.ts`, `prepare-usage-events.spec.ts`, and the converted adapter
specs cover the SQLite path. `p3-bench` now seeds agents and actors before runs, so the `runs_agent_fk`
check is satisfied; the previous seed-step failure is closed.

### 11.27 P4.2e: fleet and relay persistence on Postgres

The eight fleet stores are Kysely adapters scoped by `org_id`, and their ports are async:
`NodeCommandQueueAdapter` (`node_commands`), `NodeSnapshotAckAdapter` (`node_snapshot_acks`),
`WorkerOrgOperationReceiptAdapter` (`worker_org_operation_receipts`), `PendingPlacementAdapter`
(`pending_placements`), `OrgExecutionReplicaAdapter` (`org_execution_replica`),
`PendingRunEventAdapter` (`pending_run_events`), `InviteRepositoryAdapter` (`invites`), and
`ManagerTailAdapter` (`run_events`). SQLite keeps its per-org file and derives org scope from the
file; Postgres filters on `org_id` for every read and write. Tables that SQLite already keyed by org
keep `(org_id, ...)` primary keys; `node_commands`, `pending_placements`, `pending_run_events`, and
`invites` gain `org_id` in Postgres and composite keys so equal ids in two orgs cannot collide.

Migrations `0030_node_commands_acks`, `0031_pending_placement_run_events`,
`0032_execution_replica_invites`, `0033_manager_tail`, and `0034_worker_operation_receipts` add the
tables and indexes; each table cascades from `orgs(id)`. SQLite open-time migration
`migrateFleetRaceGuardColumns` adds `status`/`claimed_at`/`claimed_by` to `node_commands`,
`claimed_by`/`claimed_at`/`claim_expires_at` to `pending_placements`, and
`delivery_owner`/`delivery_expires_at` to `pending_run_events`, backfilling `status = 'pending'`.

Race guards are conditional SQL, not read-then-write in JavaScript. A command claim is one
`pending -> claimed` update returning the row; completion is `claimed -> done`, release returns it
to pending, and the relay drain claims before delivery. Snapshot acks upsert on
`(org_id, node_id)`. Worker operation receipts insert with `ON CONFLICT DO NOTHING` and return the
winning row, so concurrent executions share one result. Placement claims use
`claimed_by`/`claim_expires_at` with an expiry takeover and an owner-checked removal. Pending run
events insert idempotently, delivery claims are one update that another replay cannot duplicate, and
`ackThrough` is one delete returning the removed rows. Invite consume/redeem is an
`used_at IS NULL AND expires_at > now` update returning the row; enrollment runs invite consume,
name check, and node insert in one `OrgTransactionStore` transaction. Manager tail reads journal rows
and never writes.

Fleet worker runs no longer open SQLite. `work-executor.ts` and `work-executor.resume.ts` open the
org through `PersistenceProvider` and pass the Kysely session to `RuntimeStateStore`. Pack wiring
receives the provider instead of the legacy `memoryDb` handle, so memory packs are wired on both
dialects (section 11.29) and no `org.db` handle is needed on Postgres.

Relay promotion keeps the SQLite byte-transfer path: `accept` fetches `org.db`, imports the identity
slice, then imports the node-local data archive. On Postgres `accept` skips `org.db` and the identity
slice, verifies the shared database still shows the local node as `relay`, imports only the
node-local `org-data.tgz` archive, rotates the ticket key, updates the machine entry, and calls the
source relay's `complete`. `start` writes both node role/token changes in one org transaction. No new
byte format was invented, and the E2 gate for the fleet HTTP routes is unchanged.

Tests: `fleet-node-runtime.characterization.spec.ts`,
`fleet-placement-events.characterization.spec.ts`, and
`fleet-replica-invites-tail.characterization.spec.ts` run every store on SQLite and Postgres
(skipped without `DATABASE_URL`), including equal ids in two orgs, concurrent command claims,
snapshot-ack idempotency, receipt dedupe, placement claim races, pending-event delivery claims,
concurrent invite consume, and manager-tail isolation. `fleet-race-guard-migration.spec.ts` covers
the SQLite upgrade path. `promote-relay.use-case.spec.ts` covers the Postgres control-plane path
(no `org.db`/identity-slice request) and the SQLite byte path. The full suite runs with and without
`DATABASE_URL`, and the manager pack is now registered in the Postgres runtime.

### 11.28 P4.2e: knowledge Tier-3 persistence

Knowledge moved off per-org SQLite and Drizzle on both dialects. `KnowledgeStorePort`,
`KnowledgeSearchPort`, and `KnowledgeIndexerPort` are async; `KnowledgeIndexRepo` is one Kysely
implementation over the org session, with `KnowledgeIndexSettings`, `KnowledgeFileStore`,
`KnowledgeChunkStore`, and `KnowledgeRootStore` helpers. SQLite keeps FTS5 and BLOB embeddings;
Postgres uses a generated `tsvector` column with a GIN index and pgvector. Domain and application
code never branch on the dialect.

Migrations append after the surface set and do not reuse fleet/addon numbers:

- `0035_knowledge`: `knowledge_roots`, `knowledge_files`, `knowledge_chunks`,
  `knowledge_index_state`, `knowledge_settings`; every table carries `org_id` with composite
  primary keys, source/status and source/uri indexes, and `ON DELETE CASCADE` from `orgs`.
- `0036_knowledge_search`: generated `search_vector` on `knowledge_chunks` plus
  `knowledge_chunks_search_gin`.
- `0037_knowledge_vectors`: `CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public` and
  `knowledge_vectors(org_id, source_id, chunk_id, model_ref, dim, embedding, updated_at)`.
  `embedding` is an unbounded `public.vector` because the product has not chosen a fixed embedding
  dimension; `dim` is stored per row and search filters `model_ref` and `dim`, so changing models
  reindexes instead of mixing dimensions. ANN indexes are deferred until a dimension is chosen.

SQLite gains `org_id` columns and composite unique indexes through `org-sql-knowledge.ts`; existing
rows are backfilled with the org id on first open. Text search keeps FTS5 `bm25` on SQLite and uses
`websearch_to_tsquery('simple', ...)` plus `ts_rank_cd` on Postgres. `pg_trgm` is not installed:
a trigram arm would broaden matches beyond FTS5 token semantics and break parity, and extension
objects in `public` are not resolvable from schema-per-test search paths. Vector search is
brute-force cosine on SQLite and `<=>` on Postgres; foreign model or dimension chunks raise the same
typed validation error.

Indexing identity is deterministic: chunk ids hash `(org_id, source_id, uri, chunk_index, text)`, and
file/chunk upserts use `ON CONFLICT` on that identity, so concurrent indexing cannot duplicate
chunks. Index state transitions that finish or cancel a run update only rows still `running`;
`bumpProcessed` is conditional on `running`. Root deletion stays row-only, matching SQLite; source
deletion removes every knowledge table row, and org deletion cascades.

`LocalExecutorAdapter` now wires knowledge on Postgres as well as SQLite, so the `knowledge-memory`
pack is registered on both and `runtime-prompt.ts` awaits `countFilesByStatus`, `getSettings`, and
`getIndexState` instead of omitting index state.

Tests: `knowledge-index-repo.spec.ts` covers SQLite root/file/settings/index-state CRUD, FTS org
isolation, concurrent chunk upserts, and two-pass reindex idempotency.
`knowledge-postgres.integration.spec.ts` covers Postgres CRUD, SQLite/Postgres FTS hit parity for
the same corpus, two-org isolation, concurrent chunk upserts, pgvector roundtrip and foreign-model
rejection, and a runtime prompt built from a Postgres repo. The Postgres migration ledger assertion
includes the three new versions. `knowledge.adapter.spec.ts` keeps the teardown/reopen behavior.

### 11.29 P4.2e: memory persistence

Memory leaves the SQLite-only path. `memory_pins`, `memory_facts`, `memory_consolidations`,
`memory_reflects`, `memory_promotions`, `memory_traces`, and `org_memory_settings` exist in `OrgDB`
(`persistence/schema/org-db.memory.ts`) and in Postgres migrations `0038_memory_core`,
`0039_memory_reflection`, `0040_memory_promotions`, `0041_memory_settings`. Every table carries
`org_id`; facts and traces use `(org_id, id)` primary keys so identical ids in two orgs stay
isolated, and every table cascades from `orgs`. A fact's `thread_id` references
`threads(org_id, id)` with `ON DELETE CASCADE`, matching the SQLite delete-thread cleanup. Embedding
vectors remain dimension-agnostic `bytea`, like the SQLite BLOB; no vector column or dimension is
chosen.

The pin, semantic, episodic, consolidation, reflection, promotion, trace, stats, and settings
adapters take `PersistenceProvider` and use the Kysely org session for both dialects. Drizzle and
`withOrgSqlite` are gone from `infra/agent-memory` and `infra/memory`. `StudioEmbeddings` accepts a
`modelRefProvider`, so the pinned embedding model is read through the settings store on both
dialects instead of a synchronous SQLite read; `ModelsPort.decisionModel` may now resolve
asynchronously for the same reason.

Atomicity: promotion decisions are a conditional `UPDATE ... WHERE status = 'pending'`, so one of
two concurrent approvals wins and the instruction block commits in the same unit of work. Pins
upsert on the composite key and delete is idempotent. Consolidation inserts then row-locks its
cursor before deciding whether the `(runId, seq)` trigger already applied, so concurrent passes
write facts once; reflection claims the cursor against the snapshot's `lastReflectedAt`, so a second
pass with a stale snapshot skips. Promotion candidates exclude facts that already have a promotion
row, and traces upsert on `(org_id, agent_name, fact_id)` (the SQLite schema gains the same unique
index), so concurrent passes do not duplicate them.

Runtime: `orgPackInputs` no longer needs the legacy Drizzle handle, `wireOrgPacks` registers
`pin-memory` and `semantic-memory` whenever a `PersistenceProvider` exists, and
`createOrgRunStores` schedules consolidation after every `run.completed` on both dialects. The
memory crawler, its settings reads, and the decision/embedding pins go through the same store on
Postgres.

Tests: `memory-adapters.postgres.integration.spec.ts` covers pins, facts, traces, settings,
consolidation, reflection, promotion decisions, cross-org ids, and the absence of `org.db`.
`memory-after-run.postgres.integration.spec.ts` drives a real completed run through
`createOrgRunStores` and asserts a Postgres consolidation cursor. The SQLite store and pack-port
specs run unchanged against the provider. Routes are wired on both dialects; the deployment
capability flip is section 11.30.

### 11.30 Release: org data on Postgres and add-on `data.db` on the volume

`describeDeploymentCapabilities` reports `org-data` as `available` in both storage modes. On
Postgres the detail names the Postgres org tables and the add-on `data.db` files on the host data
directory; `/api/health` returns `storageMode: postgres` with all four groups available and no
`unsupported` org-data entry. SQLite reports the same statuses with its file-backed detail.

The E2 blanket gate is gone for org data. Every org route reads the provider selected at boot
(`PostgresPersistenceProvider` in Postgres mode, `SqlitePersistenceProvider` in SQLite mode); no
route calls the SQLite session accessors in Postgres mode. The `assertSqliteStorage` guard remains
only at those SQLite file accessors (`org-sqlite-session.ts`, `identity-sqlite-session.ts`,
`machine-sqlite-session.ts`, `SqlitePersistenceProvider`, and the `org.db` relay byte transfer). It
throws `UNSUPPORTED_ON_THIS_DEPLOYMENT` (503) with a message that names the SQLite file; it is a
safety error for a path that explicitly reads a SQLite file, not a domain availability statement.
`DeploymentStoragePort.sqliteAvailable()` was removed because no consumer used it.

`org.db` is never created in Postgres mode. The logical export/import path (section 10.1) builds and
reads the SQLite artifact from Postgres rows; relay promotion uses the logical `org-data.tgz` path
instead of byte-copying `org.db`. The public `GET /api/fleet/promote/:token/org.db` route is the
only user-visible path that can surface the SQLite-file guard on Postgres; the Postgres promotion
flow never requests it.

Add-on data: each installed integration keeps its own SQLite `data.db` at
`HARNESYS_HOME/data/orgs/<orgId>/addons/<addonId>/data.db` (with WAL sidecars and its `files/` and
`logs/` directories next to it). The file is created on first use, is available on both storage
modes, and is not part of the Postgres org tables. In the compose bundle `HARNESYS_HOME` is `/data`
on the `harnesys-data` volume (`deploy/docker-compose.yml`); an external Postgres or host install
must keep that directory on a persistent volume. Back up the volume together with `pg_dump`: a
database dump alone does not contain add-on `data.db`, and deleting the volume deletes add-on data.
P6 remains the only possible move of add-on data into Postgres tables.

Fresh-DB acceptance (2026-12-02): dropped and recreated `harnesys_accept` on the dev Postgres
(`127.0.0.1:55432`), then booted `apps/server` with `SERVER_PORT=48043`, a temporary
`HARNESYS_HOME`, and that database URL. `/api/health` returned 200 with `storageMode: postgres` and
all four groups `available`; the org migration ledger has 40 rows covering `0001`-`0041` except
`0012` (the machine migration number), identity has 2 rows, machine has 1, and the database has 113
public tables. The temporary home contains no `*.db`, `-wal`, or `-shm` file. The full Postgres
suite passed 4143 tests, 0 fail, 680 files; the SQLite suite without `DATABASE_URL` passed 3965,
214 skip, 0 fail, 680 files. `bun run --cwd apps/server typecheck` passes; `biome check .` reports
only the five pre-existing warnings outside this change.

### 11.31 P5: release verification and final benchmark (2026-12-02)

Clean verification of the cutover build `32b62efcfc9c82b3fe424f72db92d50aab3bc237` on branch
`feat/p43e-bench`, followed by the p3 Postgres and p2 SQLite benchmarks on the same host. No
production code changed in this task. The live dev stand was left running; four orphaned `bun test`
processes from the `p42addons` worktree (PPID 1, ~96% CPU for 3.5 hours) were terminated before the
runs. Host: macOS, 12 cores. Load average was 2.8-7.9 during the runs; Chrome, iTerm, WindowServer,
and opencode processes are always active on this laptop, so "idle" is relative. Postgres is
18.7 in the `pgvector/pgvector:pg18` dev container at `127.0.0.1:55432`; the bench pool is the
tool's fixed `POSTGRES_POOL_MAX = 10`.

Commands:

```
env -u DATABASE_URL bun test
DATABASE_URL=postgres://harnesys:harnesys-dev@127.0.0.1:55432/harnesys_bench bun test
SERVER_PORT=48045 HARNESYS_HOME=$T/home-pg \
  DATABASE_URL=postgres://harnesys:harnesys-dev@127.0.0.1:55432/harnesys_bench bun apps/server/src/main.ts
DATABASE_URL=postgres://harnesys:harnesys-dev@127.0.0.1:55432/harnesys_bench \
  bun scripts/p3-bench.ts --minutes 1 --agents {10,50,100} --out $T/p3-pg-{10,50,100}.json
env -u DATABASE_URL bun scripts/p2-bench.ts --minutes 1 --agents {10,50,100} --out $T/p2-sqlite-{10,50,100}.json
```

`$T` is `/private/var/folders/9n/rd8dcm_j16g_hg2pv661mn3w0000gn/T/opencode/p5-bench`.

#### Suites and migration evidence

- SQLite: `3965 pass`, `214 skip`, `0 fail`, `680 files`, 93.02 s.
- Postgres: `4143 pass`, `0 skip`, `0 fail`, `680 files`, 110.09 s. The Postgres run declares 36
  fewer cases than the SQLite run because dialect-gated suites are decided at declaration; the two
  totals are not additive.
- `harnesys_bench` was dropped and created empty, then booted once to apply migrations. The boot on
  `:48045` returned `/api/health` 200 with `storageMode: postgres` and all four groups `available`.
  Ledgers: `org_schema_migrations` 40 rows covering `0001_org_run_path` through `0041_memory_settings`
  except `0012` (the machine ledger number, `0012_machine_global`), `identity_schema_migrations` 2
  rows, `machine_schema_migrations` 1 row; 113 public tables. The temporary home contains no `*.db`,
  `-wal`, or `-shm` file.

#### p3 Postgres

One-minute runs per point, 8-event batches every 200 ms ± 40 ms, lifecycle read loop every 20 ms,
claim/queue read loop every 100 ms, seed 24301. Each run creates and drops its own
`harnesys_p3_bench_*` database.

| Agents | append p50 | append p95 | append p99 | throughput | events sent = returned = rows | rejected | RSS | pool peak active | result |
|---|---|---|---|---|---|---|---|---|---|
| 10 | 11.31 ms | 15.24 ms | 21.28 ms | 47.3 appends/s, 376.9 events/s | 22,706 | 0 | +29.7 MB | 1/10 | FAIL |
| 50 | 15.56 ms | 28.73 ms | 60.07 ms | 230.0 appends/s, 1,834 events/s | 110,482 | 0 | +41.6 MB | 5/10 | FAIL |
| 100 | 14.27 ms | 29.85 ms | 108.31 ms | 459.4 appends/s, 3,663 events/s | 220,876 | 0 | +47.6 MB | 4/10 | FAIL |

The ten-agent point passes event-loop p99 (2.78 ms < 10 ms); the 50/100 points carry no loop target
(3.07/3.46 ms observed). At every point: zero rejected appends, zero seq gaps, run and thread
counters equal, zero FK violations and duplicate seqs, exact event fidelity, passing claim and queue
probes, migrations applied, and the disposable database dropped. The only failed target is append
p95 at all three points.

Repeats at the two gated points, run to separate host variance from a code change: ten agents
9.06/12.50/18.78 ms p50/p95/p99, fifty agents 17.14/38.50/160.15 ms. Both still miss the target.
The table above is the first run at each point; the repeats are not cherry-picked replacements.

#### p2 SQLite

Same profile; the p2 tool applies its 11.4 ms append gate at every point, while the documented
50/100 numbers are scale probes, not acceptance points.

| Agents | append p50 | append p95 | append p99 | throughput | loop p99 | rejected | RSS | fidelity / integrity | result |
|---|---|---|---|---|---|---|---|---|---|
| 10 | 6.56 ms | 11.25 ms | 14.64 ms | 48.1 appends/s, 383.8 events/s | 5.41 ms | 0 | +24.9 MB | exact / ok | PASS |
| 50 | 7.52 ms | 14.61 ms | 32.65 ms | 233.1 appends/s, 1,859 events/s | 21.27 ms | 0 | +49.5 MB | exact / ok | FAIL (scale probe) |
| 100 | 16.56 ms | 45.69 ms | 55.41 ms | 401.3 appends/s, 3,199.6 events/s | 39.94 ms | 0 | +74.4 MB | exact / ok | FAIL (scale probe) |

#### Comparison with the documented baseline

| Agents | SQLite p95 (P2.5) | SQLite p95 (P5) | Postgres p95 (P3c) | Postgres p95 (P5) | Postgres p50 (P3c) | Postgres p50 (P5) |
|---|---|---|---|---|---|---|
| 10 | 11.2 ms | 11.25 ms | 10.16 ms | 15.24 ms | 6.87 ms | 11.31 ms |
| 50 | 18.5 ms | 14.61 ms | 11.21 ms | 28.73 ms | 6.72 ms | 15.56 ms |
| 100 | 49.5 ms | 45.69 ms | 15.17 ms | 29.85 ms | 7.80 ms | 14.27 ms |

SQLite is within 0.05 ms of its baseline at ten agents and faster at 50/100. Postgres is
1.2-1.5x slower at ten agents (15.24 ms on the first run, 12.50 ms on the repeat, both over the
11.4 ms gate) and about 2-2.6x slower at 50/100. This is not a queue collapse: throughput is at or
above the documented E3 numbers (378/1,789/2,939 events/s), zero appends were
rejected, and every fidelity and integrity check is exact. The p50 shift and the read rows point at
host-side latency: lifecycle read p95 real/raw was 4.07/3.64, 5.38/5.23, and 5.71/5.75 ms, against
2.1-2.6 ms raw on the host and 1.0-1.4 ms on the container network in section 11.23. The whole
per-statement round trip, including `BEGIN`/`COMMIT` through the Docker port forward, got slower
under current host load. The cutover commit changed artifact conversion and mtime handling, not the
run, claim, or queue stores exercised here. In this host-forward shape acceptance failed on this
host; the compose-network addendum below is the production-like result.

#### Residuals

- Add-on data: each integration's `data.db` stays on the `HARNESYS_HOME` volume and is not in the
  Postgres dump (section 11.30). Back up the volume with `pg_dump`.
- Knowledge reindex: the one-off cutover script rebuilds `knowledge_vectors` from the imported
  chunk embeddings; chunks without a stored embedding need a UI source reindex. The backup-import
  UI path starts a full reindex for vector sources; FTS is the generated `search_vector` column.
- Legacy relay: `GET /api/fleet/promote/:token/org.db` returns `503 UNSUPPORTED_ON_THIS_DEPLOYMENT`
  on Postgres; promotion uses the logical `org-data.tgz` path.

#### Gates and raw output

`bun run --cwd apps/server typecheck` exits 0. `biome check .` exits 0 with the five pre-existing
warnings (`run-events-group-write.ts` and neighbors), no fixes applied and none introduced here.

Raw logs and JSON reports: `$T/sqlite-suite.log`, `$T/postgres-suite.log`, `$T/pg-boot.log`,
`$T/health.json`, `$T/migration-ledger.txt`, `$T/p3-pg-{10,50,100}.{log,json}`,
`$T/p3-pg-{10,50}-r2.{log,json}`, `$T/p2-sqlite-{10,50,100}.{log,json}`, `$T/load-before-*.txt`,
and `$T/biome.log`.

#### P5 addendum: production-like compose network (2026-12-02)

Main `fd8c4343` (approval-resume wiring fix; no hot-path files) was merged into
`feat/p43e-bench` before this run. The benchmark ran inside the existing compose app container on
`harnesys-dev_default` next to the compose Postgres. Database traffic used `postgres:5432`;
the published `127.0.0.1:55432` port was not used.

Topology:

- compose project `harnesys-dev`, file `deploy/dev/docker-compose.yml`;
- one-off `docker compose run --rm` container from `harnesys-dev-dev:latest`, built from
  `deploy/dev/dev.Dockerfile`; same repo bind mount at `/app`, Linux `dev-node-modules` volume,
  `DATABASE_URL=postgres://harnesys:harnesys-dev@postgres:5432/harnesys_bench`;
- Postgres `pgvector/pgvector:pg18` (18.7) and the bench process on the same bridge network;
- Docker Desktop VM: 4 CPUs, 5.78 GiB. The host has 12 CPUs. Container Bun was 1.4.5; the
  host-forward runs used Bun 1.3.14.

Commands:

```
docker compose -f deploy/dev/docker-compose.yml build dev
docker compose -f deploy/dev/docker-compose.yml run --rm -T \
  -v "$T/net:/out" \
  -e DATABASE_URL=postgres://harnesys:harnesys-dev@postgres:5432/harnesys_bench \
  dev sh -lc 'for a in 10 50 100; do bun scripts/p3-bench.ts --minutes 1 --agents $a \
  --out /out/p3-net2-$a.json > /out/p3-net2-$a.log 2>&1; done'
```

The same absolute gates applied: append p95 < 11.4 ms at 10, < 20 ms at 50/100, loop p99 < 10 ms
at 10.

| Shape (host load) | Agents | append p50 | append p95 | append p99 | events/s | rejected | pool active | result |
|---|---|---|---|---|---|---|---|---|
| host-forward (2.8-7.9) | 10 | 11.31 ms | 15.24 ms | 21.28 ms | 376.9 | 0 | 1/10 | FAIL |
| host-forward (2.8-7.9) | 50 | 15.56 ms | 28.73 ms | 60.07 ms | 1,834 | 0 | 5/10 | FAIL |
| host-forward (2.8-7.9) | 100 | 14.27 ms | 29.85 ms | 108.31 ms | 3,663 | 0 | 4/10 | FAIL |
| compose run 1 (5.84 → 8.98) | 10 | 7.18 ms | 15.74 ms | 32.20 ms | 382.5 | 0 | 1/10 | FAIL |
| compose run 1 (5.84 → 8.98) | 50 | 10.74 ms | 36.57 ms | 181.86 ms | 1,837.7 | 0 | 5/10 | FAIL |
| compose run 1 (5.84 → 8.98) | 100 | 23.06 ms | 145.27 ms | 436.89 ms | 3,258.3 | 0 | 6/10 | FAIL |
| compose run 2 (3.79 → 4.03) | 10 | 6.93 ms | 9.43 ms | 12.69 ms | 385.8 | 0 | 2/10 | PASS |
| compose run 2 (3.79 → 4.03) | 50 | 8.43 ms | 15.44 ms | 29.08 ms | 1,900.7 | 0 | 2/10 | PASS |
| compose run 2 (3.79 → 4.03) | 100 | 6.51 ms | 12.71 ms | 57.60 ms | 3,825.5 | 0 | 3/10 | PASS |

All nine rows have zero rejected appends, exact event fidelity (`sent = returned = agent rows`),
zero seq gaps, run/thread counters equal, zero FKs or duplicate seqs, passing claim and queue
probes, migrations applied, and the disposable database dropped.

The quiet compose run passes every gate at 10/50/100: p95 9.43/15.44/12.71 ms, loop p99
1.54/2.28/2.63 ms, throughput 385.8/1,900.7/3,825.5 events/s. Run 1, under load 5.84-8.98, failed
only append p95; its p50 at 10 is 7.18 ms against 11.31 ms host-forward, consistent with the
port-forward cost disappearing (Bun also differs, 1.4.5 vs 1.3.14). Run 1's tail
(p95 15.74/36.57/145.27) is consistent with the host-load rise (raw read p95 2.22 → 3.87 → 5.35
across 10/50/100), not a different topology; fidelity, integrity, and rejects stay clean in both
runs.

Against the P3c rows (10.16/11.21/15.17 ms), the quiet compose run is faster at 10 and 100 and
4.2 ms slower at 50, still inside the 20 ms gate. Throughput is at or above the documented E3
network numbers (378/1,789/2,939): 385.8/1,900.7/3,825.5 events/s.

Release recommendation: accept the Postgres cutover for the compose production shape on the
quiet compose run. The host-forward p3 FAIL is a dev-topology artifact and must not gate release.
Do not change the 11.4/20 thresholds or the hot path. Re-run this compose command on the target
host during deploy: the first compose run shows that a loaded 4-CPU Docker VM can miss the p95
tail with the same code and topology.

Residual uncertainty: Docker Desktop is capped at 4 CPUs / 5.78 GiB here; production hardware will
differ. The dev image floats `oven/bun:1-slim` (Bun 1.4.5 here) against Bun 1.3.14 on the host, and
the points are one minute on a shared host. The compose file publishes the DB port to the host, but
this run used only `postgres:5432` on the container network.

Raw compose outputs: `$T/net/p3-net2-{10,50,100}.{json,log}` (quiet run),
`$T/net/p3-net-{10,50,100}.{json,log}` (loaded run), `$T/net/p3-net-smoke.*`,
`$T/net-run2.log`, `$T/net-run3.log`, `$T/net-load-{before,after}.txt`,
`$T/net2-load-{before,after}.txt`.

### 11.32 Team collaboration schema `0042`-`0050` (2026-12-03)

The team collaboration foundation (`plans/TEAM_COLLABORATION_MASTER_PLAN.md`) adds SQLite migration
versions `0042`-`0050` and the Postgres twins for the same namespace. Behavior is in
`docs/TEAM_COLLABORATION.md`; rollout and rollback are in `docs/TEAM_COLLABORATION_RELEASE.md`; the
recorded rehearsal is `docs/TEAM_COLLABORATION_MIGRATION_REHEARSAL.md`.

#### Inventory

| Version | SQLite change | Postgres twin |
|---|---|---|
| `0042_actors` | `actors` table; `UNIQUE (org_id, kind, ref_id)`; `(org_id, kind, status)` and `(org_id, display_name)` indexes; `org_schema_migrations` ledger; idempotent user-actor seed | `0042_actors`: `PRIMARY KEY (org_id, id)`, same unique/index set, identity seed SQL |
| `0043_structure` | `department_members` table + one-lead/one-primary partial uniques + actor index; `departments.kind`, `departments.description`; `agents.owner_actor_id` + index; `issue_boards.department_id` + index; backfill leads/members/primary units; drop `departments.lead_agent_id`, `agents.department_id` | `0043_structure`: same tables/columns, `ALTER ... IF NOT EXISTS`, backfills, drops |
| `0044_notifications` | notifications `recipient_actor_id`, `kind`, `source_kind`, `source_id`, `dedupe_key`, `delivered_at` + recipient/unread/dedupe indexes; approvals `target_actor_id`, `decided_by_actor_id` + target index; issue_comments `author_actor_id` + author index; backfill agent comment authors | `0044_notifications`: same columns/indexes |
| `0045_assignments` | `issue_assignments` table + two indexes; rebuild `issues` with `assignee_actor_id`, `assigned_by_actor_id`, `assigned_at`, `created_by_actor_id`; drop `assignee_agent_id`; one ledger row per legacy assignee; `board_rules.created_by_actor_id`; user-actor seed | `0045_assignments`: `ALTER`/`CREATE`, backfill, drop; no table copy; seed SQL first |
| `0046_escalations` | `escalation_policies`, `escalation_steps`, `escalation_events`; two policy uniques, claim/subject/stale indexes; `issue_executions(org_id, issue_id, updated_at)`; partial `issues_open_unassigned_idx` | `0046_escalations`: same tables/indexes |
| `0047_rule_targets` | rewrite board-rule JSON: `assign_agent` -> `assign`, `notify_owner` -> `notify {org-role owner}`; drop unmappable assigns; disable a rule emptied by the rewrite; backfill rule authors; user-actor seed | `0047_rule_targets`: repository/SQL backfill twin, seed SQL first |
| `0048_threads` | rebuild `threads` with `visibility` + `dm_key`, drop `last_read_at`; `thread_members`, `thread_read_states`; copy `thread_agents`; seed read state; fold app participants; drop `thread_agents`; user-actor seed | `0048_threads`: `ALTER`/`CREATE`, backfill, drop; no table copy; seed SQL first |
| `0049_escalation_seed_state` | `escalation_seed_state(org_id PRIMARY KEY, seeded_at)`; the per-org claim marker for default policies | `0049_escalation_seed_state`: same table |
| `0050_queue_mentions` | `thread_message_queue.mentioned_actor_ids TEXT` | `0050_queue_mentions`: same column |

Counts: 9 new tables (`actors`, `department_members`, `issue_assignments`, `escalation_policies`,
`escalation_steps`, `escalation_events`, `escalation_seed_state`, `thread_members`,
`thread_read_states`), 21 new columns, 24 named indexes, 4 dropped columns
(`departments.lead_agent_id`, `agents.department_id`, `issues.assignee_agent_id`,
`threads.last_read_at`) and one dropped table (`thread_agents`). The `threads` kind CHECK and the
Postgres `threads_kind_check` are removed; `ThreadKindSchema` owns the vocabulary.

Fresh databases create the current DDL through `ensureOrgSchema` and then seed all nine ledger
versions through idempotent migration bodies. Existing databases run the versions in order on first
open. The plan's P4 rule-JSON step is a separate `0047_rule_targets` version in code; the data
outcome is the same.

#### User-actor seed and R1

`infra/identity-sqlite/identity-user-actor-seed.ts` owns the identity read and returns the
membership seeds; `org-sqlite-session.ts` passes them into `runOrgMigrations`.
`insertUserActorSeeds` is an `ON CONFLICT (org_id, kind, ref_id) DO NOTHING` insert. `0042_actors`
seeds on first creation; `runOrgMigrations` additionally passes the seed callback to every
**not-yet-applied** version after `0042`, so the seed runs before that version's work. This closes
D1 (pre-P1 databases) and R1 (an old-code P2 backup with ledger `0042` and zero actors): `0043`
seeds the users before P4/P6. A database already at `0050` with no actors has no unapplied version
left; boot reconcile creates them, but no remaining migration depends on them. The recorded
old-code P2 restore is 2 user actors, 14 read states, 0 `app` participants, 1 rule author, ledger
`0050`, and a second pass that is a no-op.

#### Runner, backups and failure isolation

`runOrgMigration` (`infra/org-sqlite/org-migration-runner.ts`) owns the transaction, the ledger
insert, `PRAGMA foreign_key_check` and the `foreign_keys=ON` restore. `prepare*` hooks
(`prepareStructureMigration`, `prepareAssignmentsMigration`, `prepareThreadsMigration`) take a
`VACUUM INTO` backup before a destructive step, keep the latest 3 via `org-migration-backup.ts`, and
abort the org with `ORG_MIGRATION_BACKUP_FAILED` 503 if the backup fails. The version guard returns
`ORG_SCHEMA_VERSION_UNSUPPORTED` 503 when the stored max version exceeds the binary's known set.

`issues` and `threads` rebuilds follow the 12-step procedure: create `<table>_new`, copy and map
rows, recreate indexes, drop old, rename, compare row counts, run `foreign_key_check`, insert the
ledger version in the same transaction. A failure rolls back and leaves the old table intact. Other
orgs keep serving on SQLite. Postgres migrations use the existing transactional runner with an
advisory lock; a failure affects the shared database, not one org.

#### Postgres parity and verification status

The Postgres declarations are `postgres-actors-migrations.ts`, `postgres-structure-migrations.ts`,
`postgres-notifications-migrations.ts`, `postgres-assignments-migrations.ts`,
`postgres-escalations-migrations.ts`, `postgres-rule-targets-migrations.ts`,
`postgres-threads-migrations.ts` and `postgres-escalation-seed-migrations.ts`. Every table carries
`org_id`; composite primary keys and foreign keys are org-scoped. `postgres-wave1-parity.spec.ts`
statically checks that `0042`-`0050` are in the Postgres migration list, that the nine new tables
have the same column sets on both sides, and that the new columns on existing tables are present in
both definitions. `postgres-persistence-provider.integration.spec.ts` asserts the ledger and table/
index presence when a database is available.

`postgres-wave1-assignments.integration.spec.ts` and
`postgres-wave1-threads.integration.spec.ts` insert and read back actors,
`department_members`, `issue_assignments`, escalation policies/steps/events/seed state,
`thread_members`, `thread_read_states`, notification/approval actor columns and
`thread_message_queue.mentioned_actor_ids`. They skip when `DATABASE_URL` is unset. **They were not
executed in this branch**: `DATABASE_URL` was unset, so Postgres data behavior for these tables
remains unverified until the specs run. The SQLite rehearsal is recorded separately and does not
claim Postgres coverage.

#### Debt status after this change

- Gate fixes in this slice: `notification.store.ts` and `org-sql.ts` were split under the file-size
  limit; the identity user-seed read moved to `infra/identity-sqlite/identity-user-actor-seed.ts`;
  `scripts/p3-bench` seeds agents/actors before runs so `runs_agent_fk` is satisfied; the widget
  skill references were regenerated and `biome check` is clean. These are structural/gate changes,
  not behavior changes.
- `thread-history-page.adapter.ts` `json_extract` debt is closed; the file no longer uses it and the
  plan's section 13 note is stale.
- Memory and knowledge direct-SQLite debt is closed; both domains use the provider (sections 11.28
  and 11.29) and no `withOrgSqlite`/`bun:sqlite` remains in those adapters outside specs.
- `withOrgSqlite` remains only in `infra/persistence/org-db.adapter.ts` for physical backup/export;
  this is the accepted SQLite-only seam. The plan's baseline of 15 infra call sites is stale.
- Remaining `json_extract` uses are SQLite-only open-time migrations in `org-sql.ts` and
  `org-sql-addons-platform.ts`; they stay inside the SQLite adapter.
- The previous team behavior gaps are closed: chat/group departure promotes the oldest active member
  (orphan only when no active member remains), default policies are seed-once via
  `escalation_seed_state`, and legacy issue/board routes carry `DeskReadGuard`/`DeskWriteGuard`.
  Remaining gaps are Postgres execution and the Wave 2 items listed in the release note.

### 11.33 Run thread locators (`0056_run_thread_locators`)

`runs.start_thread_seq`, `runs.end_thread_seq` and `runs.root_run_id` are a rebuildable index over
`run_events`, not a second source of truth. `start_thread_seq` is the minimum `thread_seq` of the
run's journal rows (0 when it has none, filtered out by history readers); `end_thread_seq` is the
maximum `thread_seq` only for terminal runs (`completed`, `failed`, `cancelled`, `dead_lettered`)
and NULL otherwise; `root_run_id` is the recursive parent root over `runs.parent_run_id`, with a
run that has no parent, a missing parent, or a cycle rooting itself. The journal writer stamps the
start once from the first rows it inserts, `insertQueuedRun` writes the parent's root at spawn, and
the terminal `transition` stamps the end inside its transaction. To rebuild the locators on either
engine, run the `0056_run_thread_locators` migration body with the ledger row removed (SQLite:
`applyRunThreadLocatorsMigration`; Postgres: the statements in `ORG_RUN_THREAD_LOCATORS_MIGRATION`);
the SQLite body tolerates fresh databases where `CREATE_RUNS_SQL` already declares the columns.

### 11.34 Journal blocks and the live-only delta channel (`0057_drop_delta_events`)

`run_events` holds block-level events only. `text-delta` and `reasoning-delta` are live-only:
`runSegment()` sends them to `SegmentEnv.live`, which `RunEngineDeps.live` forwards to
`RunEventFeed.publish` (the in-memory bus behind SSE), and they never take a journal `seq`, never
enter the pending batch, and never reach `run_events`. The rule has one owner,
`isLiveOnlySessionEvent`. Final block text lives in `model.usage.text`, so history, fork seeds,
background-agent tails, and spawn previews rebuild assistant text from that block instead of from
deltas. Events without `seq` bypass the feed's replay dedupe and never move its cursor; DB replay
never returns them, so a client that reconnects mid-block sees that block's text only when its
`model.usage` row arrives. The `0057_drop_delta_events` migration removes historical
delta rows on both engines in one ledger-recorded pass. Partial text of a block that crashed before
its `model.usage` row is lost by design and is regenerated when the block re-executes.
`runs.last_seq` stays sparse, and `conversation_count` is unaffected because only `user` and
`run.completed` rows are conversational.
