# Model Call Ledger and Fail-Closed Triage Plan

Goal: every model call the platform makes (chat, decision, embedding, speech, transcription, image) lands in one ledger with cost, latency and status. Memory triage becomes fail-closed, re-keyed by `agent.id`, and stops re-judging facts it has already judged.

Replaces the earlier "Decision Suite" plan. That plan added a second verdict store, a policy table, a runner port and a Decisions page for a single consumer (triage). All four are dropped or deferred; see "Deferred" and "Changes from the previous plan".

## Findings that drive the design

Verified in code:

- `usage` is written in exactly one place: `recordUsage()` in `apps/server/src/app/infra/runtime/prepare-usage-events.ts`, from `model.usage` events inside a run. `run_id` is `NOT NULL`. `UsageAdapter.record()` exists but is called only from specs.
- Already billed through that path, do not re-route: in-run chat, graph route node (`model.completed` is mapped to `model.usage` in `run-engine-events.ts:179`, so route tokens already land in `usage`, without a decision marker), consolidation and reflection (`consolidate-thread-model.ts:92`, `origin: 'memory'`).
- Not recorded anywhere: triage (`promote-facts.use-case.ts`), decide tool (`org-decision.port.ts`), embeddings (`domain/knowledge/embeddings.ts`), speech (`sdk-speech.adapter.ts`), transcription (`sdk-transcription.adapter.ts`), image (`sdk-image.adapter.ts`), model probe (`sdk-model-probe.adapter.ts`).
- `candidateFactsOf()` in `promote-facts.use-case.ts` selects long-scope facts with `importance >= threshold` and does not exclude facts that were already judged. Every crawl (`MEMORY_CRAWL_INTERVAL_MS` = 6h) re-triages the same up to 30 facts per agent and writes duplicate traces. Confirm with a log count before changing it.
- Today triage is fail-open: no decision model or any transport error promotes all candidates (`fallbackVerdictsOf`).
- `memory_traces` is keyed by mutable `agent.name`; its only readers are `org-memory-trace.store.ts` and `org-memory-stats.store.ts`.

## Design

### One ledger: extend `usage`

`usage` stays the single per-call table. Verdicts, route outcomes and tool results stay in their existing projections (`memory_traces`, `run_events`); the ledger carries the call, its cost and its outcome.

New columns, `run_id` becomes nullable:

```
run_id       TEXT                          -- nullable: calls outside a run
kind         TEXT NOT NULL DEFAULT 'chat'  -- chat | decision | embed | speech | transcription | image
purpose      TEXT NOT NULL DEFAULT 'run.chat'
thread_id    TEXT
duration_ms  INTEGER
status       TEXT NOT NULL DEFAULT 'ok'    -- ok | error
```

Index `usage_purpose_ts_idx(purpose, ts)`.

`kind` and `purpose` are enums defined once in `packages/contracts/src/usage.ts` (`USAGE_KINDS`, `USAGE_PURPOSES`) and imported by server, harnesys and webui. Initial purposes: `run.chat`, `graph.route`, `tool.decide`, `memory.consolidate`, `memory.reflect`, `memory.triage`, `memory.embed`, `knowledge.embed`, `speech.synthesize`, `speech.transcribe`, `image.generate`, `model.probe`. Adding a call site adds one enum value.

Not added (no consumer yet): per-call payload storage, `quantity` columns for audio seconds or characters. Speech and transcription rows carry `duration_ms`, zero tokens, `pricing_source = 'none'`. Both columns are additive later.

Migration (`org-sql-usage.ts`): SQLite cannot drop `NOT NULL`, so use the existing `rebuildUsageTable` pattern. Rebuild runs when `kind` is absent (or the existing cost-type condition holds), creates the full new shape, copies old rows with defaults `kind='chat'`, `purpose='run.chat'`, `status='ok'`, recreates the three existing indexes plus the new one. Update `CREATE_USAGE_SQL` and `schema/usage.ts` to the same shape. One transaction.

### One writer, two bindings

Pricing and insert move into one function in `infra/usage/usage-ledger.ts`: `writeUsageRow(db, entry): string` (returns the usage id). It reuses `normalizeUsage`, `priceUsage` and `usagePriceSources`; error rows get cost 0 and `pricingSource 'none'`.

- In-run: `recordUsage()` in `prepare-usage-events.ts` calls it with the run's `tx`, `runId` set, `kind`/`purpose` taken from the `model.usage` event (default `chat` / `run.chat`).
- Out-of-run: `ModelCallLedgerPort` (`domain/usage/model-call-ledger.port.ts`, abstract class, `record(orgId, entry): string`), adapter in `infra/usage` calling `writeUsageRow` on `withOrgSqlite`. `UsageAdapter.record()` and `NewUsageRecord` are extended to this shape and implemented through the same function; no second insert path.
- Background code that already holds an org `db` (memory crawler, `PromoteFactsUseCase`) receives a `record` closure over `writeUsageRow(db, ...)` instead of the port, so it never opens a second connection against its own writes.

`ModelCallEntry`: `kind`, `purpose`, `status`, `agentId?`, `threadId?`, `runId?`, `model`, `modelId?`, `usage` (raw provider usage), `durationMs?`.

A helper `measuredCall(record, meta, fn)` times `fn`, records `status: 'error'` and rethrows on failure, records `ok` with the provider usage otherwise. Call sites wrap their provider call with it; none build rows by hand.

### In-run events

`SessionEvent` `model.usage` (`packages/harnesys/src/ports/session-events.ts`): replace `origin?: 'memory'` with `kind?` and `purpose?` (contract enums). Cascade: `consolidate-thread-model.ts` emits `purpose: 'memory.consolidate'` / `'memory.reflect'`; `webui/.../model-context.ts` and its spec switch from `origin === 'memory'` to `purpose?.startsWith('memory.')`; `replay-thread-history.ts` is unaffected (it keys on `text`/`toolCalls`).

Route node (`graph.ts` ~1964): add `kind: modelKind` and `purpose: 'graph.route'` to the `model.completed` metadata; `run-engine-events.ts` copies both into the `model.usage` event. No new event type.

### Call sites in scope

| Call site | kind | purpose | Binding |
|---|---|---|---|
| `OrgDecisionPort.evaluate` (decide tool) | decision | `tool.decide` | `ModelCallLedgerPort`; `runId` from `ToolContext.runId` passed through `DecisionEvaluationRequest.runId` (new optional field), `agentId`/`threadId` from `CapabilityScope` |
| `PromoteFactsUseCase.triageOf` | decision | `memory.triage` | `record` closure over the crawler's `db` |
| `StudioEmbeddings.embed` | embed | `memory.embed` / `knowledge.embed` | `ledger` and `purpose` become required in `StudioEmbeddingsDeps`; one row per `embedMany` batch; tsc forces all 8 construction sites (`get-memory-status`, `org-run-stores`, `org-pack-registrations.helpers`, `memory-crawler`, `agent-memory.adapter`, `knowledge-embeddings`, `knowledge.adapter` x2) |
| `SdkSpeechAdapter` | speech | `speech.synthesize` | port |
| `SdkTranscriptionAdapter` | transcription | `speech.transcribe` | port |
| `SdkImageAdapter` | image | `image.generate` | port |
| `SdkModelProbeAdapter` | by probed kind | `model.probe` | port |
| graph route node | decision | `graph.route` | existing event path, see above |

Audit task, same phase: `sdk-text.adapter.ts`, hook `promptModel` (`runtime-ctx.ts`), `test-agent-hook.use-case.ts`, compaction summary. For each, confirm whether it already reaches `usage` through a `model.usage` event; if not, wrap it with `measuredCall`. A call that already emits `model.usage` must not also be recorded through the port (double billing).

### Reports and budgets

- `usage-runs.report.ts` groups by `runId`: add `isNotNull(usageTable.runId)` to its filter and to the totals query. `usage-issues.report.ts` already filters; `usage-summary.report.ts` is safe on the thread path and intentionally includes run-less rows otherwise.
- `usage.adapter.ts`: `unpriced` excludes `status = 'error'`; `groupBy` accepts `purpose` and `kind` (extend `groupByOf`, `UsageGroupBy`, `keyExpressionOf`, the contract in `contracts/src/usage.ts`).
- `memberAggregate` left-joins `runs`; run-less rows surface under the existing null-member row. No change.
- `sumAgentDayCostUsd` (agent daily budget) now includes run-less rows that carry an `agent_id`, i.e. triage and agent-scoped embeddings count against the daily budget. This is a deliberate behavior change: it is real spend. `sumRunTokens` and `sumCostUsdByRunIds` are unchanged.

### Triage: fail-closed, idempotent, keyed by `agent.id`

`memory_traces` stays the triage projection (it carries `fact_id`, `importance`, `instructions`, which no other store has). Changes:

- Rebuild with `agent_id TEXT NOT NULL` replacing `agent_name`, plus `usage_id TEXT`. Backfill in SQL inside the ensure step: `agent_id` from `agents` joined on `org_id` and `name`. Rows whose name no longer resolves are deleted: they are already unreachable from every reader (readers filter by the current name) and the table is a capped diagnostic journal. Existing `'fallback'` rows are kept as history; the `fallback` enum value stays in `MemoryTriageVerdictSchema` for them but no writer emits it.
- Index `memory_traces_org_agent_created_idx` on `(org_id, agent_id, created_at)`.
- `MemoryTraceRow.agentName` becomes `agentId`; `list-memory-traces.use-case.ts`, `memory.controller.ts` (`GET memory/traces`) and the webui consumers (grep `MemoryTraceRow`) switch; display names resolve at read time. `org-memory-stats.store.ts` `triageTimesOf` groups by `agent_id` and maps to the name when merging with the name-keyed fact stats.
- Retention stays keep-N per agent (`MEMORY_TRACES_KEEP`), now by `agent_id`.

Fail-closed in `PromoteFactsUseCase`:

- No decision model resolved (`findDecisionModelCoords` returns undefined): return without promoting, writing traces or marking facts. `GetMemoryStatusUseCase` already resolves the decision model; the Memory settings page shows "triage disabled: no decision model" with the path to fix it (attach a Decision-kind model on the Models page).
- Transport or provider error on a batch: stop, apply the verdicts of earlier successful batches, record the failed call in the ledger with `status: 'error'`, log a warning. Failed candidates are retried next crawl. No retry loop inside a pass.
- `fallbackVerdictsOf` and `NO_DECISION_MODEL_REASON` are deleted with their tests; `warnTriageFallback` is deleted.
- Each successful batch writes its traces in one transaction, all rows referencing that batch's `usage_id`.

Idempotency: add `memory_facts.triaged_at TEXT` (additive `ALTER`, `migrateAgentMemoryConsolidationColumns` precedent). `candidateFactsOf` adds `AND (triaged_at IS NULL OR triaged_at < updated_at)`; a successful verdict (promoted or dropped) sets `triaged_at` in the same transaction as the traces. Editing a fact's text bumps `updated_at` and makes it eligible again. Behavior note: editing the triage rubric no longer re-judges previously dropped facts.

Unchanged on purpose: `promoteConfidence` stays in the agent memory policy (it already lives on the agent, so it is `agent.id`-scoped and rename-safe); `promoteThreshold` stays; `org_memory_settings.decision_model_id`, `embed_model_id`, `triage_rubric` stay; the Settings → Memory page and the decide tool's pack-level model pin are untouched.

## Deferred (additive when a second consumer exists)

Ship with the injection guard, the first org-level decision use case; the guard still needs its untrusted-content seam mapped first. At that point add, without touching the ledger:

- `decision_policies(org_id, usage_key, agent_id NOT NULL DEFAULT '', model_id, enabled, params JSON, updated_at)`, `PRIMARY KEY (org_id, usage_key, agent_id)` (empty string, not NULL, so the key is actually unique in SQLite). Threshold, fallback and rubric live in `params`, validated by the use case's own Zod schema.
- A registry of specs (factory provider, arrays are not DI tokens), a controller, and a Decisions settings page reading the ledger (`kind = 'decision'`, grouped by `purpose`) plus the use case's own projection.
- Payload storage (verbatim prompt) as a separate TTL table keyed by `usage_id`, only if a use case other than triage needs it.

Dropped: per-use-case chat-model fallback (self-reported confidence, second execution path), P3 consolidation dedup, P2 retrieval rerank, P5 events routing, `decision_verdicts`, `DecisionRunnerPort`.

## Order

1. Ledger: contracts enums; `usage` rebuild + schema; `writeUsageRow`; `prepareUsageEvents` stamping; `SessionEvent` `purpose`/`kind` and webui cascade; route node metadata; `ModelCallLedgerPort` + `measuredCall`; call sites in the table; audit task; report fixes; `groupBy`.
2. Triage: `memory_traces` rebuild and contract/reader switch; `triaged_at`; fail-closed; ledger link; delete fallback code.

Each step is shippable alone. Step 1 changes no user-visible behavior except new cost rows and the budget effect above.

## Performance and non-regression

- No new synchronous model call and no polling. The ledger adds one small insert per existing call; embeddings add one row per batch, memory writes one row per fact write.
- `usage` has no retention by design (billing ledger).
- Triage idempotency removes repeated decision calls; expect crawl decision calls per agent to drop to the number of new or edited candidates.
- Gate: `memory.triage` call count per crawl before and after (from the ledger itself).

## Verification

Gates: `bunx tsc --noEmit` (server, webui, contracts, harnesys), `bunx biome check`, `bun test` on touched dirs, server boot on the dev stand (DI check: `StudioEmbeddingsDeps` and the new port are token classes, never `import type`).

Critical tests only (7):

1. `usage` rebuild migration: old rows keep values, get `kind='chat'`, `purpose='run.chat'`, `run_id` accepts NULL.
2. `prepareUsageEvents` stamps `kind`/`purpose` from the event (route and consolidation) and defaults to `chat`/`run.chat`.
3. `writeUsageRow` run-less: NULL `run_id`, priced through `priceUsage`, error row has cost 0 and `status='error'`.
4. `usage-runs.report` ignores NULL `run_id`.
5. `memory_traces` migration: `agent_id` backfill by name, orphan rows deleted, `'fallback'` rows preserved.
6. Triage fail-closed: no model leaves promotions, traces and `triaged_at` untouched; batch 2 failure keeps batch 1 results.
7. Triage idempotency: a judged fact is skipped until `updated_at` moves past `triaged_at`.

Existing specs: `promote-triage.spec.ts` loses the `fallbackVerdictsOf` cases; `org-memory-trace.store.spec.ts` moves to `agent_id`.

Live check on the dev stand (no platform changes, no browser). Paste into an agent thread that has the decision pack and a Decision-kind model:

> Call the decide tool once with state "Order #4412 shipped late and the customer asks for a refund." and one boolean question "Is the customer asking for money back?". Reply with the answers only.

Then in `~/.harnesys-dev` org.db:

```
SELECT kind, purpose, status, run_id IS NOT NULL AS has_run, thread_id IS NOT NULL AS has_thread, duration_ms, model
FROM usage ORDER BY ts DESC LIMIT 1;
```

Pass: `kind=decision`, `purpose=tool.decide`, `status=ok`, `has_run=1`, `has_thread=1`, `duration_ms>0`. Fail: no new row, `purpose=run.chat`, or `has_run=0`.

Triage check: trigger a memory crawl twice with no fact edits. Pass: `SELECT count(*) FROM usage WHERE purpose='memory.triage'` increases only on the first crawl, and `memory_facts.triaged_at` is set for judged facts. Disable all Decision-kind models and crawl: pass = no new `memory_traces` or `memory_promotions` rows and the Memory settings page shows the disabled state; fail = candidates appear in the review queue.

## Risks and open items

- Fail-closed is user-visible: orgs with no Decision-kind model stop getting promotion candidates until they attach one; the Memory settings page says so.
- Agent daily budgets now include background spend with an `agent_id` (decision recorded, easy to exclude by `purpose` in `sumAgentDayCostUsd` if you disagree).
- `usage` rebuild runs once on existing org databases; take a copy of `~/.harnesys-dev` org.db and run the ensure on the copy first.
- Other memory tables (`memory_facts`, `memory_pins`, `memory_consolidations`, `memory_promotions`) still key by `agent.name` and orphan on rename. `memory_facts.triaged_at` inherits that key. Known defect, separate change.
- Speech and transcription rows are unpriced until audio pricing exists; the `unpriced` counter reports them honestly.

## Changes from the previous plan

- Dropped `decision_verdicts`, `DecisionRunnerPort`, `usage_key` and `origin` in favor of `usage.kind`/`usage.purpose` plus existing projections.
- Dropped the P0 `decision_policies`, registry, controller and Decisions page: every P0 setting already has an owner. Designed and fixed (unique key, `org_id`, `params`) under "Deferred".
- `promoteConfidence` is not migrated.
- Dropped chat fallback.
- Added: embeddings, speech, transcription, image, probe and decide in the ledger; triage idempotency (`triaged_at`); report fixes; usage budget effect.
- Corrected: the route node already writes to `usage` through `model.completed`; what it lacked is a decision marker, not a ledger row.
