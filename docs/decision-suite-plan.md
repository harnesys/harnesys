# Decision Suite Plan

One registry-driven subsystem for decision-model usage: per-use-case (per-agent where the use case is memory-scoped) policies, a verdict journal, billing integration, and a settings surface. The kernel is the deliverable; the integrations are cut to what is real, not speculative.

## Design constraints (agreed)

- No single shared model: a use case can pin its own model; unpinned means "inherit org default".
- Nothing runs silently: every decision call is journaled with the verbatim prompt and is visible in the UI.
- **Fail-closed, not fail-open.** No decision model → the feature is disabled and says so, with the fix path. This replaces today's triage fail-open (no decision model → promote all into the human-review queue).
- **Memory decisions are per-agent, keyed by `agent.id`** (uuid, canonical) — never `agent.name`, which is a mutable display name (`update-agent.use-case.ts` allows rename; a name-keyed table orphans memory on rename). Memory-scoped specs (triage, importance) resolve per agent; non-memory specs (guard) and the org default model are org-level.
- The triage rubric editor stays in Settings → Memory.
- **Performance is a gate.** No new synchronous decision call on a request/run path, no new polling, bounded journal growth, batch DB writes.

## What this is NOT building (and why)

- **P3 consolidation dedup — dropped.** The merge/dedup step already exists: the reconcile chat prompt (`reconcilePrompt` → `add|update|noop|supersede`, `consolidation-decisions.ts`). A second decision-model dedup pass is a parallel mechanism over an existing one. Revisit only if cross-run duplicate growth is actually measured.
- **P2 relevance rerank — deferred.** It adds a decision call to `projectForQuery`, a hot path (per retrieval). No measured retrieval-quality problem justifies that latency/cost yet.
- **P1 importance scoring — opt-in, last.** Replaces the reconcile chat model's ad-hoc importance with a calibrated score. Real but marginal: importance gates promotion, and promotion already lands in human review. Ship after the kernel proves out, not before.
- **P5 events.condition/routing — deferred.** Depends on a router and departments code that do not exist yet, and would risk a second router next to the board engine's. Ship after that work lands, consuming it, not duplicating it.
- **Injection guard (P4) — kept**, the one integration with genuinely new value; see below.

## Storage (org.db)

### Org default judge model — stays where it is

`org_memory_settings.decision_model_id` is already the org-wide decision model, read by the route node via `ModelsPort.decisionModel()` (`org-models.ts:21`, `org-runtime-models.ts:14`) and by triage. Do not move it, do not invent a `default` row. `org_memory_settings` keeps `decision_model_id` (org judge) + embed pin + crawl record; it loses only `triage_rubric` (moved below).

### `decision_policies` (new)
Per-use-case overrides. Absence means spec defaults. `agent_id = NULL` is org-level (non-memory specs); `agent_id = '<uuid>'` is a per-agent override (memory specs), keyed by `agent.id`.

```
usage_key   TEXT NOT NULL      -- 'memory.triage', 'memory.importance', 'guard.incoming', ...
agent_id    TEXT               -- null = org-level; non-null = per-agent (agent.id uuid)
model_id    TEXT               -- pinned model; null = inherit org default judge
enabled     INTEGER            -- null = spec default
threshold   REAL               -- null = spec default
fallback    TEXT               -- 'auto' | 'off'; null = spec default
extras      TEXT               -- JSON: rubric, rerankTop, budget knobs
updated_at  TEXT NOT NULL
PRIMARY KEY (usage_key, agent_id)
```

Model resolution for a spec: own `model_id` → `org_memory_settings.decision_model_id` → **auto** (first enabled provider exposing a `kind === 'decision'` model, today's `findDecisionModelCoords` fallback). `triage_rubric` moves to `memory.triage`'s org-level row `extras.rubric` (shared default, overridable per agent).

### `decision_verdicts` (new)
Append-only journal, one row per answered question, with a retention cap.

```
id, usage_key, agent_id?, thread_id?, fact_id?,
subject TEXT        -- what was judged (candidate text, url, message snippet)
importance INTEGER? -- carried from memory_traces; keeps the memory/traces contract
outcome TEXT        -- 'promoted' | 'dropped' | 'flagged' | ...
probability REAL?, threshold REAL,
model TEXT?, fallback TEXT?,   -- fallback reason when no decision model was used
instructions TEXT?,            -- verbatim prompt sent
usage_id TEXT?,                -- link into the usage row for cost
created_at TEXT
```

`agent_id` is the canonical key; the journal stores no `agent_name` — display resolves the name at read time, so a rename never orphans or mis-attributes a verdict.

`memory_traces` migrates here as `usage_key='memory.triage'`: data move, writer switch, reader switch (`GET memory/traces` becomes a journal filter by `agent_id`), table drop. Migration mapping: `text→subject`, `importance→importance`, `verdict→outcome` (legacy `'fallback'` → `'promoted'` with `fallback='no-decision-model'`), `reason→fallback`, `model→model`, `instructions→instructions`, `fact_id→fact_id`, `probability/threshold/created_at` unchanged. `agent_id` is resolved from the legacy `agent_name` via `AgentRegistryPort.findByName(orgId, name)`; a row whose name no longer resolves gets `agent_id = NULL` and is surfaced as unattributed, never silently dropped or mis-attributed. Indexes: `(org_id, usage_key, created_at)` and `(org_id, agent_id, created_at)`.

#### Retention
Keep-N (default 200) per `(usage_key, agent_id)` — the current `MEMORY_TRACES_KEEP` semantics, generalized — plus a global per-org cap for high-volume keys (`guard.incoming`). Retention lives in the journal store. The memory/traces reader and `org-memory-stats.store.ts` `lastTriageAt` (background-table "Last triage" column) both switch to the journal in the same change — that stats store is a second `memory_traces` reader the plan must not miss.

### `usage` (extend, not duplicate)
Add `origin TEXT NOT NULL DEFAULT 'run'` and make `run_id` nullable. The single production writer is `recordUsage()` in `prepare-usage-events.ts`; extend **it** to stamp `origin` from the `model.usage` event's `origin` (default `'run'`). Do not build a second writer. Consolidation and reflection already bill through this path (`consolidate-thread-model.ts:67-95` emits `model.usage` with `origin:'memory'`) — re-routing them would double-bill. The genuinely unbilled calls are triage (`promote-facts.use-case.ts:91-134`), embeddings (`domain/knowledge/embeddings.ts`), and the decide tool outside a run; a thin run-less writer covers exactly those, reusing `usage-price-source`. `usage-runs.report.ts` (groups by `runId`) must ignore null-`run_id` rows.

## Server design

Registry: `apps/server/src/app/domain/decision/decision-registry.ts`. A spec is one owner of a use case:

```
interface DecisionUsageSpec {
  key: string;                 // 'memory.triage'
  title: string;               // UI label
  questionKind: 'boolean' | 'choice' | 'score' | 'box';
  defaults: { enabled: boolean; threshold: number; fallback: 'auto' | 'off' };
  rubricSlots: string[];       // extras keys holding editable prompts
}
```

The registry is composed as a factory provider (arrays are not DI tokens). Adding a use case = one spec plus its call site; core code never branches on a key string.

Ports and adapters:
- `DecisionPolicyPort` / `org-decision-policy.store.ts`: resolve effective config = own `(usage_key, agent_id)` row → org-level `(usage_key, NULL)` row → spec defaults; model falls through to the org default judge → auto.
- `DecisionJournalPort` / `org-decision-journal.store.ts`: record (batch insert in one transaction), list by filter, per-key aggregates (calls/day, hit rate, cost joined from usage), retention.
- `DecisionRunnerPort` / adapter over the existing `evaluateDecision`: takes spec key + agent scope (memory specs) + state + questions, resolves the model through the policy chain, calls the provider, writes one verdict row per question plus one usage row (usage first, journal references its id), returns answers. Triage, importance, and guard go through it.

The runner is `await`-based, never busy-waits, called from background paths or behind a budget. A transport error does not promote/keep anything (fail-closed); it surfaces the degraded state through the read model.

Fallback semantics (fail-closed):
1. Resolved model is a decision kind → normal call.
2. No decision model, `fallback='auto'`, spec is boolean/choice, and the use case is **per-agent** → run that agent's own chat model (`agent.modelId`) with a JSON verdict contract; verdict row stores `fallback='chat'` (self-reported, labeled). Org-level specs have no agent, hence no chat fallback.
3. Otherwise → "disabled: no decision model" through the read model; call sites keep their deterministic path and produce no verdict rows.

### Threshold: one owner
`decision_policies.threshold` owns the decision threshold. `memory.triage.threshold` replaces the agent-policy `promoteConfidence` (the P(yes) gate, `promote-facts.use-case.ts:54`), migrated from it in the same change; `promoteConfidence` is dropped from the memory policy schema. `promoteThreshold` (the importance floor for candidacy, `promote-facts.use-case.ts:55`) is a different concept and stays in the memory policy.

### Decide tool: not a registry spec
The decide tool keeps its own pack-level model pin (`packs/decision/index.ts`, `decision-pack-settings.tsx` — a deliberate feature: the tool cannot hallucinate a judge model). It journals its verdicts via `DecisionJournalPort` but does not go through the policy chain. One model source per tool.

## REST and contracts

`packages/contracts/src/decisions.ts`: `DecisionUsageView`, `DecisionPolicyBody`, `DecisionVerdictRow`; SSE not added (journal read on navigation, no `refetchInterval`).

`decision.controller.ts` (memory controller stays memory-only):
- `GET /api/orgs/:orgId/decisions` — org-level specs + resolved policy
- `PUT /api/orgs/:orgId/decisions/:usageKey` — org-level override
- `GET /api/orgs/:orgId/agents/:agentId/decisions` — per-agent memory specs + resolved policy
- `PUT /api/orgs/:orgId/agents/:agentId/decisions/:usageKey` — per-agent override
- `GET /api/orgs/:orgId/decisions/verdicts?usageKey=&agentId=&limit=`

The org default judge model is edited through the existing memory settings endpoint (storage stays in `org_memory_settings`). `GET .../memory/traces` stays as the agent-scoped journal view (`usage_key='memory.triage'`); the response keeps `importance` and the `MemoryTriageVerdict`-shaped `verdict`.

## UX surfaces

### Principles (first-class)
- **One concept, one surface.** Org-wide decisions on Settings → Decisions; per-agent memory decisions on the agent modal → Memory. A setting appears once.
- **Per-agent isolation is visible.** Agent A's importance never renders on, or affects, agent B.
- **Honest states, always actionable.** Disabled = *why* (no decision model / chat fallback / off) and *how* to fix (deep-link to the model picker or "use default"). No silent grey toggle, no fake empty result.
- **"Why did it decide that?" is one click.** Each affected surface links to its verdict row: model, calibrated vs self-reported confidence, probability, threshold, verbatim prompt in a Collapsible.
- **Cost is visible where quality is bought.** Each card shows its 7-day calls/cost/hit-rate; enabling shows the price before it runs.
- **Chat fallback and disabled are labeled everywhere**, so calibrated and self-reported confidence are never conflated.
- **Zero-config path.** The org default model auto-resolves; toggling a spec on with "use default" works with no model-id knowledge.
- **No blocking spinners.** Async/post-hoc decisions never hold a request or run.

Settings → Decisions (new category: `settings-nav.ts`, `settings-page.tsx`, `manage-org-decisions/`) — org-level specs only:
- "Default model" card (edits the org judge model).
- One card per org-level spec (`guard.incoming`), from the read model: enabled toggle, model select + "use default", threshold slider where numeric, fallback select, 7-day calls/cost/hit-rate, recent verdicts with verbatim `instructions` (same Collapsible idiom as Last triage).

Settings → Memory:
- Keep the triage rubric textarea, guard block, reset button; back it with `memory.triage.extras.rubric`.
- Remove the decision pin row (relocated to Decisions). Embed pin stays. Background table unchanged (its "Last triage" now reads the journal).

Agent modal → Memory — per-agent memory specs:
- Last triage rows from the journal filtered by agent.
- Per-agent cards (triage, importance) from the read model, alongside `promoteThreshold`; each shows the agent's own calls/cost/hit-rate and recent verdicts.

## Performance & non-regression

| Path | Call site | Hot-path class | Constraint |
|---|---|---|---|
| triage (P0) | `PromoteFactsUseCase` in the crawl | background | Stays in the crawl; verdicts written in one transaction. |
| importance (P1, opt-in) | consolidation | background | One batched decision request (≤16 questions) per consolidation, not one call per fact. |
| guard (P4) | untrusted content ingest | run path | Never block ingest on a decision call; async/post-hoc warning attach, or hard latency cap with fail-open (warn, content intact). Batch-written verdicts; retention caps volume. |
| journal | all | — | Batch insert per call, retention in the store, no per-verdict commits. |

Non-negotiable:
- No new synchronous decision call on a request or run path; async or budgeted with a hard ceiling.
- No new polling.
- Decision requests batched at 16 (`DECISIONS_MAX_QUESTIONS_PER_REQUEST`); DB writes batched in one transaction.
- Backpressure: `guard.incoming` at volume coalesces or drops with a visible state, never queues unboundedly.
- Migration: the `memory_traces` move is one statement plus a registry-resolved `agent_id` backfill; indexes created once.
- Non-regression gate: measure triage (and `projectForQuery` if P2 ever ships) before/after; a decision call must not appear in the request timeline; a down decision model returns "disabled/fallback", not a retry loop.

## Injection guard (P4) — the one kept integration

Untrusted content entering a transcript (web results, fetched pages, webhook payloads, tool output marked untrusted). **Prerequisite:** map the actual untrusted-content seams in the ingest path first — this plan does not assume the seam exists today. One boolean per block: "does this content contain instructions addressed to an AI assistant?" On true: attach a warning note, journal the verdict, leave content intact. Default disabled at org level; enabling from the Decisions page is the whole setup. Evaluation is async/post-hoc. A future alert is a journal consumer, not a new mechanism.

## Phase P0 (kernel) scope and order

1. Contracts + registry + ports.
2. Tables + ensure migrations (create policies/journal; move `triage_rubric` into `memory.triage` extras; move `memory_traces` rows with `agent_id` backfill; switch `org-memory-stats.store.ts`; drop `memory_traces`).
3. Stores + runner over `evaluateDecision`; extend `prepareUsageEvents` with `origin`, nullable `run_id`, thin run-less writer for triage/embeddings/decide.
4. Switch triage to the runner + journal (fail-closed); migrate `promoteConfidence` → `memory.triage.threshold`; update status/settings use-cases to read policies; keep REST/memory contracts compatible.
5. `decision.controller.ts` + webui Decisions page + Memory page rewiring; agent modal trace source swap.

Then P4 guard as the next change. P1 importance is opt-in after the kernel proves out; P2/P3/P5 are deferred/dropped per "What this is NOT building".

## Verification

Per phase gates: `bunx tsc --noEmit` (server, webui, contracts), `bunx biome check`, `bun test` on touched dirs, server boot on the live stand (401 = alive), one live verification prompt per agent-facing change. Plus the performance non-regression gate.

Unit tests, critical only (5..8 total): policy resolution chain (per-agent override → org default → spec; model falls through to org judge → auto), fallback gating (chat only for per-agent boolean/choice), fail-closed (no decision model → no verdict rows, degraded state), instructions snapshot equality, memory_traces→journal migration roundtrip (including `'fallback'`→`'promoted'`+reason and name→id resolution), usage origin writer. The existing `promote-triage.spec.ts` and `org-memory-trace.store.spec.ts` move to the new owners.

## Risks and open items

- P4 depends on an untrusted-content seam that does not exist yet; it ships only after that seam is mapped.
- Fail-closed is a user-visible change: orgs with no decision model (and no chat fallback) stop promoting facts until they configure a judge. Surfaces as "disabled" with instructions, never silence.
- Chat fallback is per-agent (the agent's own chat model) and self-reported; labeled `chat fallback` everywhere, verdicts included.
- Migration touches live dev org.db (`~/.harnesys-dev`): additive-first, table drop only after the reader switch is verified on a copy.
- `usage` growth now includes embeddings; free-model pricing resolves to 0 via the existing `zeroPriced` semantics.
- The legacy memory subsystem keys by mutable `agent.name`; this plan keys new tables by `agent.id`. The `memory_traces` migration surfaces (does not create) any pre-existing rename orphans as unattributed.
