# Run Persistence Optimization Plan

Status: approved design, ready for implementation.
Source design discussion: `inner-docs/RUN_PERSISTENCE_ARCH.md` (author notes) + chat agreement (2026-12-06).
Reviewer: the orchestrating agent that wrote this plan. Implementer reports back; review happens after the whole plan, not per task.

## 1. Goal

Reduce write amplification and read cost of run persistence without adding a storage layer and without losing durability semantics:

1. **Checkpoints on boundaries only, atomic with the journal.** `run_snapshots` stops being written on every engine `state.commit` (today: full Snapshot JSON on every `model.chunk` ≈ every 6 text deltas). It is written only at block boundaries, inside the same DB transaction as the corresponding `run_events` write.
2. **No deltas in the journal.** `text-delta` / `reasoning-delta` never touch `run_events`. Final text already lives in `model.usage`. Live streaming is served from memory via a dedicated live channel (today it rides the journal flush — see §3).
3. **Read path via denormalized locators.** History pages stop doing `GROUP BY run_events` + recursive CTE + per-row `LEFT JOIN`; they page over integer locators on `runs`.

Product decisions already made (do not reopen):
- Partial text of an unfinished block after a hard crash is **accepted as lost** (it is regenerated when the block re-executes). No file buffer for now; it can be added later as an additive layer without touching this design.
- Checkpoint payload stays the **full Snapshot** (including `state.messages`). Only write frequency and atomicity change.

Non-goals: no new storage engine (files/Redis), no changes to §14.1 legacy (`integrations`/`connectors`/`sources`), no compaction jobs, no read caches.

## 2. Binding rules for the implementer

- Read `/Users/mikestotik/Projects/Harnesys/AGENTS.md`. "Architecture Standards (Clean Architecture, DDD, SOLID, DRY)" and "Engineering Discipline" are binding by name. If you cannot satisfy them, stop and report options instead of hacking around.
- Gates: `biome check .`, `tsc --noEmit` from repo root; `bun test` for touched specs.
- Boot verification after any DI/module change: run the server once on your own port with a temp `DEV_HARNEYSYS_HOME` (see `.env.example`). Do not use port 47473/5173 of the live stand; never kill it.
- brix DI: never `import type` on an injected token (metadata erases to `Object`); arrays/interfaces are not tokens. Only boot proves DI.
- Style: kebab-case, no default exports, English UI text, ~300 lines/file, `interface` for objects, no enums, no comments except deliberate unfinished-feature markers.
- Tests: update existing `*.spec.ts` that encode old behavior (they are listed per task). New specs only where a check genuinely needs them (migration golden, boundary predicate, live passthrough). Do not chase coverage. Never adjust logic to satisfy a test — the spec list below reflects deliberate behavior changes.
- Dual persistence: SQLite (per-org, `apps/server/src/app/infra/org-sqlite/`) AND Postgres (`apps/server/src/app/infra/persistence/postgres/`). Every schema change lands in both, with migrations.
- Efficiency: read the named files before editing, batch edits per file, one typecheck at the end of each task.

## 3. Current architecture map (verified in code)

Write path:

- `packages/harnesys/src/application/run-engine-segment.ts` — `runSegment()`: maps engine events via `eventToSessionEvent`, pushes **every** SessionEvent (including `text-delta`/`reasoning-delta`) into `ctx.pending`, allocates a journal `seq` for each via `admit()` → `env.events.next(runId)`. Flush to `env.events.append()` on: `journalBatch` size, tool boundary, journal boundary card, or `liveFlushMs`.
- `apps/server/src/app/infra/runtime/sqlite-run-events.adapter.ts` — `SqliteRunEventStore` wraps `RunEventGroupCommit`.
- `apps/server/src/app/infra/runtime/run-events-group-commit.ts` — batches appends (256 ops / 2048 events / policy `delayMs`), writes in one transaction via `requireRunTransactionExecutor`, then after commit fires `deps.onAppend`.
- `apps/server/src/app/infra/runtime/org-runtime.ts:61-73` — `onAppend` → `eventBus.publish` → `RunEventFeed` bus → SSE consumers. **Live deltas ride the durable journal**: a delta becomes visible to SSE only after its DB transaction commits.
- `apps/server/src/app/infra/runtime/runtime-state.adapter.ts:123-167` — `RuntimeStateStore.commit()` upserts the **full** Snapshot JSON into `run_snapshots` on every engine state commit (including `model.chunk`), in its own transaction, ahead of the journal batch. Terminal status deletes the row here.
- Terminal transition (`lifecycle.transition`) writes `run.completed/failed/cancelled` into `run_events` and updates `runs` in a separate transaction.

Read path:

- `apps/server/src/app/infra/thread/thread-history-page-runs.query.ts` — `rootsBeforeOf` (GROUP BY over `run_events`), `subtreeRunIdsOf` (recursive CTE over `runs`), `hiddenRunsBeforeOf` (GROUP BY).
- `apps/server/src/app/infra/thread/thread-history-page-events.query.ts:211` — `pageRowsOf` does `LEFT JOIN runs` per event row only for `agent_id`/`agent_name`, which already exist in `run_events.metadata`.
- `apps/server/src/app/infra/thread/thread-history-page.adapter.ts` — `listPage` ≈ 15+ sequential queries.

Delta consumers (all must keep working):

- Live SSE folding: `apps/webui/src/entities/session/model/apply-incoming.ts`, `coalesce-events.ts`, `session-batches.ts`.
- Background agent status tail: `apps/server/src/app/infra/runtime/org-runtime-run-control.ts` — `tailTextOf()` folds `events.tail(spawnId, 0)` filtered to `text-delta`/`reasoning-delta`.
- Feed replay: `packages/harnesys/src/application/run-event-feed.ts` — `subscribe()` = DB `tail()` replay + live bus, dedupes by `seqOf(ev) <= lastSeq`.

Schema owners:

- SQLite DDL: `apps/server/src/app/infra/org-sqlite/org-sql-run-org.ts:62` (`runs`), `org-sql.ts:723` (`run_snapshots`). Drizzle mirror: `apps/server/src/app/infra/org-sqlite/schema/runs.ts`, `schema/run-events.ts`, `schema/run-snapshots.ts`. DB interface: `apps/server/src/app/infra/persistence/schema/org-db.ts`.
- Postgres migrations: `apps/server/src/app/infra/persistence/postgres/postgres-core-migrations.ts` (versioned; last seen `0020_run_snapshots_org_audit`).

## 4. Target invariants

- I1 (journal): `run_events` contains block-level events only; the assistant's final text is in `model.usage` (already true for completed blocks — `run-events-final-answer.ts` reads it).
- I2 (checkpoint): a `run_snapshots` row for a run exists iff the run is non-terminal in DB; its write is committed in the same transaction as the boundary journal event it accompanies. The checkpoint never runs ahead of the journal.
- I3 (recovery): unchanged semantics — `RuntimeStateStore.load()` from `run_snapshots`, else `branch-state-seed` from `run_events` (`apps/server/src/app/infra/runtime/branch-state-seed.ts`). `recoverOrphanedRuns` untouched.
- I4 (live): SSE consumers receive deltas in real time from an in-memory channel; events with no `seq` are live-only and are not replayed from DB.
- I5 (locators): `runs.start_thread_seq` / `end_thread_seq` / `root_run_id` are integer locators set once at run creation and once at terminal transition; they are a rebuildable index over `run_events` (the source of truth), never a second truth. After backfill no NULLs exist.

## 5. Tasks

Execute in order. After each task: gates + boot check + report delta.

### Task 0 — Baseline measurements (named-owner numbers, required by repo rules)

Produce, on a dev stand with a realistic thread (script under `scripts/`, throwaway or kept as `scripts/profile-run-persistence.ts`):

- Write profile of one full dialogue turn: count of transactions, inserted rows, and bytes into `run_events` and `run_snapshots`. Instrument the SQLite session (Kysely logging or a counting executor).
- `EXPLAIN QUERY PLAN` for the four history queries (`rootsBeforeOf`, `subtreeRunIdsOf`, `hiddenRunsBeforeOf`, `pageRowsOf`) and wall-time p50/p95 of `listPage` on the same thread.
- Store the numbers in this file (append a "Measurements" section). Task 5 repeats them and compares. No tuning constants anywhere in Tasks 1–3 may be introduced without a number from here.

Acceptance: numbers recorded; no behavior change.

### Task 1 — Boundary checkpoints, atomic with the journal (Axis 1)

Files: `packages/harnesys/src/ports/runtime-state.ts` (port contract), `packages/harnesys/src/domain/` (boundary predicate — one owner, DRY), `apps/server/src/app/infra/runtime/runtime-state.adapter.ts`, `apps/server/src/app/infra/runtime/run-events-group-commit.ts`, `run-events-group-write.ts`, `sqlite-run-lifecycle.adapter.ts` (terminal/ask/wait transitions), wiring in `org-runtime.ts` / `org-runtime.types.ts`.

1. Domain predicate `isDurableBoundaryCommit(snapshot, events)` (name to taste, one exported owner in `packages/harnesys`): true iff
   - `snapshot.status` is terminal, or
   - `snapshot.cursor.interrupt !== undefined` (ask/wait), or
   - `events` contains `model.usage`, `compaction`, or a `tool` event with phase `completed`/`failed`/`skipped`.
   Everything else — notably `model.chunk` and any delta-only commit — is memory-only.
2. `RuntimeStateStore.commit()`: keep `super.commit()` (in-memory state stays current on every commit), but **stop opening its own transaction**. On a boundary commit it registers the serialized snapshot in a per-org pending-checkpoint registry (new small class in `apps/server/src/app/infra/runtime/`, injected via brix; concrete class token, no `import type` on the token). Non-boundary commits: no DB interaction at all.
3. `RunEventGroupCommit.writeBatch()` (the journal transaction owner): inside the existing `runInTransaction`, after inserting the event rows, flush the pending checkpoint for every `runId` in the batch (upsert `run_snapshots` via the same executor) and clear the registry entry. This is what makes I2 hold.
4. Terminal path: fold the snapshot **delete** into `lifecycle.transition`'s transaction (it already writes the terminal journal event and updates `runs`). Same for the ask/wait pauses (`guardedTransition` with `needs_input`/`waiting`): the snapshot upsert rides that transaction via the same registry. `RuntimeStateStore` no longer deletes rows itself.
5. Failure windows (must be reasoned in the report): journal flush fails → pending checkpoint stays, retried on next flush; crash → both journal and checkpoint lag memory by ≤ one block and remain mutually consistent; the block re-executes from the last durable boundary. Lease loss (`lease_stale`) → pending checkpoint is dropped together with the dropped journal batch.

Update specs: `runtime-state.adapter.spec.ts`, `sqlite-run-lifecycle.adapter.spec.ts`, `permission-resume-cycle.fakes.ts`, `recover-orphaned-runs.spec.ts` (terminal delete moved), `run-events-group-commit.spec.ts`, `sqlite-run-write-path.spec.ts`. Add one spec for the boundary predicate (pure logic).

Acceptance: instrumented profile shows `run_snapshots` upserts per model call drop from ~deltas/6 to 1–2; `model.chunk` produces zero DB writes; crash-recovery spec (kill between boundary flushes) recovers from the previous boundary with a consistent journal.

### Task 2 — History read via `runs` locators (Axis 3)

Files: `org-sql-run-org.ts` (DDL), `schema/runs.ts` (Drizzle), `org-db.ts`, `postgres-core-migrations.ts` (new version), `thread-history-page-runs.query.ts`, `thread-history-page-events.query.ts`, `sqlite-run-lifecycle.adapter.ts` (writers), migration + backfill for both engines.

1. Add columns to `runs`: `start_thread_seq INTEGER NOT NULL DEFAULT 0`, `end_thread_seq INTEGER`, `root_run_id TEXT`. (Default 0 only to satisfy NOT NULL during migration; backfill fills real values, then the default is never used — set both at create.)
2. One-time backfill migration (both engines): `start_thread_seq` = min `thread_seq` of the run's journal rows; `end_thread_seq` = max for terminal runs, NULL for non-terminal; `root_run_id` = the recursive root over the existing parent linkage (computed once in the migration; afterwards written at create).
3. Writers: `lifecycle.create` sets `start_thread_seq` (the thread seq allocated with `run.started`) and `root_run_id` (parent's root for spawns, else self); terminal `transition` sets `end_thread_seq` (last allocated thread seq for the run). Integer writes, once each — no JSON.
4. Readers: rewrite `rootsBeforeOf` as a range query on `runs` by `start_thread_seq`; `subtreeRunIdsOf` as `WHERE root_run_id = :root`; `hiddenRunsBeforeOf` as a count over the locator range. `pageRowsOf`: drop the `LEFT JOIN runs`; take agent info from `run_events.metadata` (verify `appendWithinTx` always stamps `agentId`/`agentName` into metadata — it does today; if a run row was missing, metadata is absent and the event is shown without agent, same as today's JOIN-NULL case).
5. Document the rebuild procedure (one paragraph in `docs/PERSISTENCE_LAYER.md`): locators are derived from `run_events` and can be recomputed by the backfill algorithm.

Update specs: `thread-history-page.adapter.spec.ts`, `thread-history-page-runs.query` (if it has one), `workspace-ref-migration.spec.ts` / migration specs pattern (add backfill golden for both engines).

Acceptance: `EXPLAIN QUERY PLAN` for `listPage` shows no `GROUP BY run_events`, no recursive CTE, no per-row JOIN; `listPage` query count ≤ 5; results identical to pre-change on the measured thread (golden compare of the assembled page).

### Task 3 — Deltas out of the journal; dedicated live channel (Axis 2)

Files: `packages/harnesys/src/application/run-engine-segment.ts`, `packages/harnesys/src/ports/run-event-store.ts` (types), `packages/harnesys/src/application/run-event-feed.ts`, `packages/harnesys/src/application/run-engine-events.ts`, `apps/server/src/app/infra/runtime/org-runtime.ts` (wiring), `org-runtime-run-control.ts` (tail), `apps/webui/src/entities/session/model/coalesce-events.ts` (history assembly), migration for both engines.

1. Domain filter, one owner in `packages/harnesys` (e.g. `isLiveOnlySessionEvent`): `text-delta` and `reasoning-delta`.
2. `runSegment()`: live-only events are **not** `admit()`ed (they consume no journal seq) and never enter `ctx.pending`. They are passed to a new `SegmentEnv.live(events)` sink immediately. Everything else unchanged. The boundary ledger and compaction anchors are unaffected (deltas were kind `other`).
3. Live sink wiring: `SegmentEnv.live` → `eventBus.publish` (the in-memory bus the feed subscribes to). Deltas are now delivered **before** DB commit instead of after — strictly lower latency.
4. `run-event-feed.ts` `subscribe()`: events with `seq === undefined` bypass the `seqOf(ev) <= lastSeq` dedupe (they cannot be replayed). DB replay (`tail`) never returns them. Contract note in the code-adjacent spec: a client reconnecting mid-block loses the partial live text until the block's `model.usage` arrives — accepted product decision.
5. `tailTextOf()` in `org-runtime-run-control.ts`: input deltas no longer exist in the journal; rebuild the tail from block events — `model.usage` text (clip to existing `TAIL_RUN_MAX_CHARS`) and tool markers. Coarser but honest; update the `agents_status` tool description if it promises per-chunk tail detail (check `create-thread-tools.ts:131` — it already claims delta fragments are excluded; now make the runtime match the claim).
6. webui history assembly: verify `coalesce-events.ts` history path consumes `model.usage` blocks (live path in `apply-incoming.ts` keeps delta folding for the live stream). If the history path folds deltas from replayed events, switch it to blocks.
7. Data migration (both engines): `DELETE FROM run_events WHERE type IN ('text-delta','reasoning-delta')`. Completed blocks are unaffected — their full text is in `model.usage` (verify with a golden fixture on a real dev-stand DB before/after: the assembled history page is byte-identical except fragments of crashed blocks, which are accepted as lost). Deltas of crashed blocks vanish — that is the agreed loss, state it in the migration report.
8. `runs.last_seq` / seq allocation: journal seqs simply become sparser consumers of the same monotonic counter; no schema change. `isConversationalEventType` and `conversation_count` do not count deltas — verify and state in the report.

Update specs: `run-engine-segment`-covering specs (`permission-resume-cycle.fakes.ts`, `branch-state-seed.spec.ts` if it seeds deltas), `run-event-feed.spec.ts`, `org-runtime-run-control.spec.ts`, `thread-history-slice.spec.ts`, `thread-history-page.adapter.spec.ts` (delta seeds → block seeds), `in-memory-run-event-store.spec.ts`, webui specs in `entities/session/model/`. Add golden: journal contents of a simulated dialogue contain no delta rows and the same set of block rows as before.

Acceptance: write profile shows zero `run_events` rows proportional to tokens (only block rows); SSE stream still renders streamed text live (verify by the agent-facing prompt, §6); reconnect mid-block shows the block after completion.

## 6. Final step — verification, contracts, report

1. Contracts in the same diff: `docs/PERSISTENCE_LAYER.md` (three roles, boundaries, locators, live-only events), tool descriptions touched in Task 3.5, `inner-docs/RUN_PERSISTENCE_ARCH.md` is the user's file — do not edit it.
2. Repeat Task 0 measurements; append before/after to the Measurements section.
3. Gates: `biome check .`, `tsc --noEmit`, `bun test` (touched specs), boot check with DI (server starts, one dialogue runs, `run_snapshots` written only at boundaries — observable via instrumentation).
4. Agent-facing change (repo rule): deliver a self-contained prompt a developer can paste into a live dev-stand agent thread: send a message in a thread, watch tokens stream live (deltas still visible in UI), then verify pass/fail markers — (a) journal contains no `text-delta`/`reasoning-delta` rows for the new run, (b) exactly one `run_snapshots` upsert per `model.usage`/`tool.completed`, (c) `runs` row has correct `start_thread_seq`/`end_thread_seq`/`root_run_id`, (d) history page of the thread is unchanged vs the same thread before the change, (e) restart the server mid-run and confirm the run re-executes the unfinished block and completes.
5. Report back: exact class/method names added/changed, specs updated/deleted and why, gate results, measurement deltas, deviations from this plan with reasons. Vague reports are rejected.

## 6a. Measurements

Baseline (2026-12-06, before changes), `scripts/profile-run-persistence.ts` against the live dev-stand org DB copy `~/.harnesys-dev/orgs/cff5d246-9672-4ac0-a083-ec7162a320a6/org.db`, thread `b121dfa5-8ca8-48a7-b9f6-29ef520c1ba9` (14 runs, 36 326 journal rows):

| Metric | Value |
|---|---|
| Journal rows | 36 326 |
| Journal metadata bytes | 10 418 003 |
| `text-delta` + `reasoning-delta` rows | 34 833 (95.9% of rows) |
| Largest turn (`352ab164…`) journal rows | 17 621 (16 837 deltas, 5 252 403 bytes) |
| Largest turn `model.usage` / tool boundary rows | 79 / 154 |
| Estimated engine commits, largest turn | 3 304 (2 747 model chunks) |
| Estimated snapshot bytes written, largest turn | 309 354 926 current vs 37 430 782 boundary-only (14.1× fewer upserts: 3 304 → 234) |
| Estimated snapshot bytes written, whole thread | 411 428 040 current vs 49 332 455 boundary-only |

Read profile, same thread, `listPage(limitRuns=20)`, 10 samples:

| Query | Plan shape |
|---|---|
| `rootsBeforeOf` | temp B-tree GROUP BY; correlated parent subquery; temp B-tree ORDER BY |
| `subtreeRunIdsOf` | recursive CTE, scan + parent index lookup per level |
| `hiddenRunsBeforeOf` | GROUP BY over `run_events`; automatic partial covering index |
| `pageRowsOf` | `run_events` thread index + per-row `runs` primary-key LEFT JOIN |

`listPage` wall time: p50 280.23 ms, p95 333.16 ms (610 events returned).

Task 5 repeats this script on the same DB copy/thread and appends the after numbers.

### After (Tasks 2 + 3, same thread, migrated copy)

`bun scripts/profile-run-persistence.ts --iterations 10` on a `VACUUM INTO` copy after 0057:

| Metric | After | Baseline |
|---|---|---|
| Journal rows | 1 493 | 36 326 |
| Journal metadata bytes | 3 600 413 | 10 418 003 |
| `text-delta` + `reasoning-delta` rows | 0 | 34 833 (95.9%) |
| Largest turn (`352ab164…`) journal rows | 784 (79 `model.usage`, 154 tool boundaries, 0 chunks) | 17 621 |
| Journal rows written per model chunk | 0 | 1 |
| Estimated snapshot upserts, largest turn | 234 boundary-only | 3 304 (14.1×) |
| `listPage` p50 / p95 | 40.43 ms / 56.90 ms (Task 2 pre-0057: 189.89 / 231.16) | 280.23 / 333.16 |
| `listPage` SQL statements | 9 (min = max) | 9–10 |
| `listPage` result | 666 events, min=5798 max=35623 hiddenBefore=2 | 610 events, min=19884 max=35623 hiddenBefore=3 |

The post-0057 page includes more roots because removing delta bytes lets the 1.5 MB page budget cover the whole thread; assistant text and reasoning still come from `model.usage` blocks (155/169 usage blocks in the thread carry text; the rest are tool-call-only blocks).

`EXPLAIN QUERY PLAN` after: `rootsBeforeOf` and `hiddenRunsBeforeOf` use `runs_thread_start_seq_idx` ranges (no temp B-tree, no `GROUP BY run_events`); `rootSubtreeRunIdsOf` uses `runs_root_run_idx`; `pageRowsOf` uses the `run_events` thread primary key plus a `runs` subquery, with no per-row `LEFT JOIN` and no recursive CTE.

Open acceptance gap: Task 2's `listPage` ≤5-statement target was not reached (9). The remaining statements are `rootsBeforeOf`, `rootSubtreeRunIdsOf`, `boundaryLooseSeqsOf`, `pageRowsOf` (twice when in-range loose events exist), `looseSeqsInRangeOf`, `looseSeqsAfterOf`, `hasEventsBeforeOf`, `hiddenRunsBeforeOf`, `firstUserThreadSeqOf`, `waitingForProfileIdOf`. Consolidation requires merging the root page and loose-event lookups plus the header lookups; not done in this pass.

## 7. Explicit prohibitions (things that will fail review)

- No file-based journal, Redis, second queue, or read cache — the design explicitly rejected them.
- No per-delta DB writes under a different table name; no compaction job.
- No compat branch keeping deltas "for now" (dual write path) — the migration is a one-shot delete; the journal format invariant after deploy is "blocks only".
- No `if (provider === ...)`-style switches, no magic timeouts/retries without a Task 0 number and a named owner.
- Do not touch §14.1 legacy surfaces, `thread_message_queue` semantics, `usage` billing, or `threads` counters.
- Do not edit `inner-docs/*` or delete existing behavior specs to make gates green without reporting each one.

## 8. Execution notes

- One implementing agent, sequential tasks (Task 1 and Task 2 both modify `lifecycle.transition`, so do not parallelize them across agents).
- Estimated touch surface: ~12 server files, ~5 package files, ~10 spec files, 2 migration paths.
- If a boundary predicate cannot be expressed from the data visible in `RuntimeStateStore.commit()` (snapshot + events + meta), stop and report — do not guess engine internals.
