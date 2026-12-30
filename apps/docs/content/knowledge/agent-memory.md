---
title: "Agent memory"
order: 8
description: "Pins, semantic facts, episodic hits, promotion, decay scoring, tools, and every memory policy setting with its default."
---

# Agent memory

Agent memory is provided by two packs on the agent: `pin-memory` (the `pin` tool and pin projection) and `semantic-memory` (the `memory_read` and `memory_write` tools, automatic fact projection, and background processing). Both are configured per agent in the agent editor's **Capabilities** and **Memory** panes. Memory facts and pins are keyed by organization and agent name; there is no cross-agent sharing. See [Memory overview](/knowledge/memory/) for the knowledge/memory split and [Organization memory](/knowledge/org-memory/) for organization-wide pins, triage rubric, and background passes.

## Pins

Pins are named rule text rows in `memory_pins` for one agent (`key` + `text`, unique per org + agent + key). The source is `agent` when written by the tool or `human` when edited in the agent inspector.

The `pin` tool takes an `action`:

| Action | Input | Behavior |
| --- | --- | --- |
| `set` | `key` + `text`, or `pins: [{key,text}]` | Upserts by key. Batch mode attempts each pin and returns `{ records, failed }`. |
| `remove` | `key`, or `keys: [...]` | Deletes by key and returns `{ removed, not_found, failed }`. |
| `list` | optional `query`, `limit` (1..200), `offset` | Without filters returns the raw array. With any filter returns `{ items, count, total, offset, limit, nextOffset? }`, each item containing `{ key, text }`, sorted by key; `query` matches key/text case-insensitively. |

The pack instructions say to use pins only for durable workspace rules and not for secrets or temporary task details. The pack settings expose `maxItems` defaulting to **32**. The `pin` tool enforces it: updating an existing key is always allowed, while adding a new key when the scope already has `maxItems` pins fails with `pin limit reached: at most <N> pins for this agent; remove a pin before adding a new key` (large batches report the rejected entries in `failed`). Projection also includes at most `maxItems` pins and stops before exceeding the policy's `pinBudgetTokens` (default **1500** tokens) budget (estimated as `ceil(text.length / 4)`); it is suppressed when the memory policy has `read: false`. Pin projection appends pin text in updated-desc, key-asc order. Projected pins are tagged `memory-pin` in context notes.

Humans can add, edit, and delete pins from the agent inspector's **Memory → Pins** tab (the server `GET/PUT/DELETE /orgs/:orgId/agents/:agentId/pins/:key` routes). The `maxItems` cap is enforced by the `pin` tool and by projection; the human `PUT` route itself does not reject extra pins (projection still includes at most `maxItems`). Pin text is limited to 20,000 trimmed characters; empty text is rejected.

## Facts

Semantic facts are rows in `memory_facts`. A fact has one of two scopes:

- **`session`** — tied to a thread (`thread_id`). Visible only in that thread; removed when the thread is deleted. Written without a `threadId` (for example from the agent inspector or a console call) they have no thread and are hidden from thread-scoped views.
- **`long`** — durable for the agent. Visible across all of the agent's threads.

A fact can be addressed by `id` or by `key` within its scope. Writing a fact with a `scope` + `key` replaces the existing visible record for that key (upsert) and returns it; a keyless write inserts a new record. Importance is an integer 0–10; writes default to **5**.

Visibility rules used by list/search/projection: rows must belong to the org and agent; `session` rows must match the current thread (or have no thread); archived, superseded, and promoted facts are hidden. `list` with `includeArchived: true` returns archived and superseded/promoted rows as well. Promoted facts are excluded from search because their text has been appended to agent instructions; if a search misses but matches a promoted fact's text, the empty-result hint says the memory was promoted into instructions.

### Tools

`memory_read` actions:

- `search` — `query` (required), optional `k` (1..50, defaults to policy `searchDefaultK`), `minScore`, `scope`. Returns compact rows (`id`, `key`, size, `updatedAt`, `accessCount`, embedding state, first line). With no embedding model or no matching vector the ranking uses lexical match plus decayed relevance; see below.
- `get` — `id` or `key`, optional `scope` (needed when a key exists in both scopes). Returns the full record and optionally increments access count / logs retrieval.
- `list` — optional `scope`, `limit`, `compact`, `includeArchived`. Compact returns summaries instead of full texts.

`memory_write` actions:

- `write` — one `{ scope, text, key?, importance?, supersedes? }` or a `facts` batch. `supersedes` marks the listed fact ids superseded in the same write. The response includes `duplicates` when near-duplicate detection is on.
- `update` — by `id` or `key` with new `text`, or an `updates` batch; `importance` is optional.
- `merge` — combines `ids` into one new keyed fact (`key`, `text`) and supersedes all listed ids in the same scope.
- `delete` — by `id`/`key` or `ids`/`keys` batch. Archives by default; `purge: true` deletes permanently. Responses report `deleted`/`removed`, `not_found`, and per-item failures.

Batch actions process items independently and return per-entry failures; a single-item action throws the error. Write-time policy checks:

- Empty fact text is rejected (`fact text is empty`).
- With `requireLongKey: true`, a long-scope write without a non-empty key is rejected with `long-scope memory requires a non-empty key; use a short stable key, e.g. <topic>-<slug>`.
- With `writeDedupeMode: "warn"` (default), writes that are near-duplicates (cosine similarity at or above `writeDedupeThreshold`, default 0.9) still succeed but include up to three `duplicates` in the response.
- With `"require-supersede"`, a near-duplicate rejects the write with `near-duplicate memory found: ... Call memory_write action "write" with supersedes: [ids], or use memory_write action "update" / action "merge".` With `"off"`, no duplicate check runs.

### Fact projection into context

Before a run (or before each user message when `projectPerMessage: true`, the default), the `semantic-memory` pack injects a memory index of visible facts when `read` is not false:

- Candidate scopes come from `autoProjectSession` (default off) and `autoProjectLong` (default on).
- If the user message is at least `relevanceMinChars` characters long (default **1**), `projectForQuery` scans up to 1,000 visible facts in the selected scopes, scores them against the message, applies `minScore`/`topRatio` thresholds, and takes up to `relevanceTopK` (default 8) matches. With embeddings configured, vector similarity drives matching; facts lacking a current-model vector can backfill remaining slots when `projectBackfillHot: true` and thresholds are both 0.
- Otherwise `projectForWindow` takes the most recently updated facts (then higher importance), up to `projectLimit` (default 20).
- Lines are clipped to `factClipChars` (default 200) and included until `projectBudgetTokens` (default 800) would be exceeded. Each line shows key (or `#id`), clipped first line, `updated DD.MM`, and access count. If more facts exist than fit or were shown, a trailing note says how many were shown and to call `memory_read` action `get` for full text.
- Projection is cached per run (and per message digest when `projectPerMessage` is true, capped at 16 entries).

Access counts and retrieval logs are controlled by `accessTouchOnProject` (default off), `accessTouchOnSearch` (default off), `accessTouchOnGet` (default on), and `retrievalLog` / `retrievalLogDays` (default off, 14 days). Logged retrievals are returned by `GET .../memory/retrievals`; triage traces by `GET .../memory/traces`.

### Reindexing facts

Each fact stores `embeddingModel`, `embeddingState` (`indexed`, `missing`, `failed`), and `embeddingError`. Embeddings use the org memory embedding pin, or automatically the first available embedding model. When a fact's `embeddingModel` differs from the active model, the inspector marks it stale. `POST .../semantic/:id/reindex` re-embeds one fact; `POST .../memory/reindex` (SSE) and the **Reindex** button re-embed all outdated facts for the agent. Per-fact failures are kept and reported (`embeddingError`). Costs are recorded under purpose `memory.embed`.

## Episodes

Episodes are not a separate stored memory type in the current implementation. "Episodic" data is read from run events through the episodic port (`OrgEpisodicPort`), which queries `run_events` joined with `threads`:

- `search` accepts `query`, optional `threadId`, optional `agentId`, optional `limit` (default 20), and `conversationalOnly`. It searches the `run_events` full-text index (SQLite FTS5 `run_events_fts`; Postgres `search_vector` tsvector column with a GIN index) matching all query terms with the last term as a prefix, optionally filters `agentId` in event metadata, maps `user` events to role `user` and `run.completed` to role `assistant`, extracts `metadata.author.displayName`, and returns hits ordered by timestamp and sequence descending. An empty query returns recent events when `matchAllOnEmpty` is requested (used by reflection). `index()` is a no-op.
- Reflection calls episodic search with an empty query, the agent id, and `reflectEpisodicLimit` (default 50), clipping each hit to 400 characters and appending **Recent episodic experience (JSON)** to the reflection prompt.
- The threads pack exposes org-scoped thread search (`threads action "search" scope=org`) through the same episodic port.

Because there is no separate episode store, episodes follow thread retention and `run_events` history. They are only visible in memory through reflection inputs and the read-only reflection trail in the agent inspector, not as editable records.

## Promotion

Promotion moves a high-importance long fact into the agent's standing instructions after human approval:

1. With `promote: true`, the background pass collects long facts with importance at or above `promoteThreshold` (default 8), up to `promoteCandidatesLimit` (default 30).
2. Candidates are batched to a decision model as boolean questions built from the org triage rubric plus the instruction test (see [Organization memory](/knowledge/org-memory/) for the exact question rules and rubric).
3. Promoted candidates are stored in the promotion queue and shown as pending cards in the agent inspector; dropped candidates are recorded in the triage trace only. Fallback verdicts occur when no decision model or the call fails; they queue only when `promoteOnMissingModel: true`.
4. **Approve** (`POST .../memory/promotions/:promotionId/approve`) marks the promotion approved with actor `user`, marks the fact `promotedAt`, and appends an instruction line `- [YYYY-MM-DD] <fact text>` to the agent's instructions (or records it as already present). **Reject** marks it rejected and leaves the fact unchanged. A promotion that was already decided (or does not exist) returns `Memory promotion not found or already decided`; a busy database on approval returns `database busy, retry promotion approval`.
5. Promoted facts are hidden from search and projection (they live in instructions), and the fact's pending promotion is removed when the fact is deleted.

The inspector's **Triage** list shows each trace with verdict icon, candidate text, probability compared with the threshold, model, reason, and expandable exact instructions. The background pass updates `lastTriageAt` from the traces.

## Decay

Memory ranking combines three signals in `relevanceScore`:

```
score = importance × 0.5^(ageDays / decayHalfLifeDays) × (1 + ln(1 + accessCount))
```

- `importance` is the fact's 0–10 value.
- `ageDays` is time since `updatedAt`, clamped at 0.
- `decayHalfLifeDays` defaults to **30**.
- `accessCount` increments when implicitly touched (`accessTouchOnProject`, `accessTouchOnSearch`, `accessTouchOnGet`).

Where it is used:

- **Vector search (`memory_read action "search"`):** final score is `cosineSimilarity + lexicalScore × searchLexicalWeight + ln(1 + relevanceScore) × searchRelevanceWeight`; defaults are lexical weight **1.5** and relevance weight **0.01**. When embeddings are unavailable or the fact has no matching vector, similarity is absent and the row is kept only if `minScore` and `topRatio` are both 0.
- **Thresholds:** `searchMinScore` / `projectMinScore` (0 disables) require minimum cosine similarity; `searchTopRatio` / `projectTopRatio` (0 disables) keep hits within that ratio of the best similarity.
- **Fallback ranking:** when no vector exists, facts are ranked by `relevanceScore × (1 + lexicalScore)`.
- **Access updates** run inside the same transaction as the search/projection; the inspector shows access counts and `lastAccessedAt`.
- **Retention:** archived facts are purged after 7 days during background passes; archival deletion in the inspector also cleans up pending promotions. Retrieval-log rows are purged after each agent's `retrievalLogDays`.

Projection ordering is deterministic: most recently updated first, then importance, then id; query projection scans the latest 1,000 visible facts in the selected scopes before scoring.

## Limits

All policy fields live in the agent's `memoryPolicyJson` and are validated strictly by `MemoryPolicySchema` (unknown keys make the policy invalid and it is ignored in favor of `DEFAULT_MEMORY_POLICY` behavior). Values are clamped by schema bounds; the UI inputs apply the same bounds. Defaults:

| Policy field | Default | Range | Effect |
| --- | --- | --- | --- |
| `read` | `true` | boolean | Inject pins and projected facts into the context window |
| `consolidate` | `false` | boolean | Extract/reconcile facts after runs and include the agent in background passes |
| `reflect` | `false` | boolean | Periodically synthesize session facts into long memory |
| `enforce` | `false` | boolean | Nudge when a run makes no memory writes |
| `promote` | `false` | boolean | Queue high-importance long facts for promotion |
| `minSteps` | `3` | 0..1000 | Steps before an enforcement nudge |
| `maxNudges` | `1` | 0..10 | Max nudges per thread |
| `reflectInterval` | `24` | 1..720 hours | Minimum time between reflections |
| `decayHalfLifeDays` | `30` | 1..3650 | Half-life for relevance decay |
| `promoteThreshold` | `8` | 0..10 | Minimum importance for promotion candidates |
| `promoteConfidence` | `0.5` | 0..1 | Minimum triage probability to promote |
| `consolidateModelId` | unset | model id | Model for consolidation/reflection; inherits agent primary model when empty or unresolvable |
| `projectLimit` | `20` | 1..100 | Max facts projected per run without a query |
| `projectBudgetTokens` | `800` | 100..8000 | Token budget for projected facts |
| `pinBudgetTokens` | `1500` | 100..8000 | Token budget for projected pins |
| `relevanceTopK` | `8` | 1..50 | Max query-relevant facts fetched |
| `relevanceMinChars` | `1` | 0..1000 | Minimum user message length to trigger query projection |
| `factClipChars` | `200` | 40..2000 | Clip length for fact text in the context window |
| `projectMinScore` | `0` | 0..1 | Minimum similarity for projected facts |
| `projectTopRatio` | `0` | 0..1 | Relative-to-best similarity cutoff for projection |
| `projectBackfillHot` | `true` | boolean | Fill leftover slots with facts lacking vectors |
| `projectPerMessage` | `true` | boolean | Recompute projection for each user message |
| `searchMinScore` | `0` | 0..1 | Minimum similarity for `memory_read` search |
| `searchTopRatio` | `0` | 0..1 | Relative cutoff for search |
| `searchDefaultK` | `10` | 1..50 | Default result limit for search |
| `searchEmptyHint` | `true` | boolean | Add a hint when search finds nothing |
| `writeDedupeMode` | `warn` | `off`/`warn`/`require-supersede` | Near-duplicate handling on writes |
| `writeDedupeThreshold` | `0.9` | 0..1 | Cosine similarity counted as near-duplicate |
| `requireLongKey` | `false` | boolean | Reject keyless long-scope writes |
| `accessTouchOnProject` | `false` | boolean | Count projections as accesses |
| `accessTouchOnSearch` | `false` | boolean | Count search hits as accesses |
| `accessTouchOnGet` | `true` | boolean | Count reads as accesses |
| `consolidateMinConfidence` | `0` | 0..1 | Drop extraction/reconcile/reflect decisions below confidence |
| `promoteOnMissingModel` | `false` | boolean | Queue all candidates when triage cannot run |
| `extractMaxEvents` | `200` | 1..5000 | Conversation events per extraction pass |
| `extractMaxInputChars` | `0` | 0..2,000,000 | Character cap on extraction input; 0 unlimited |
| `reconcileFactsLimit` | `100` | 1..1000 | Existing facts sent to reconcile |
| `reflectFactsLimit` | `100` | 1..1000 | Session/long facts loaded per reflection |
| `reflectEpisodicLimit` | `50` | 1..1000 | Episodic hits loaded per reflection |
| `promoteCandidatesLimit` | `30` | 1..1000 | Candidates triaged per pass |
| `retrievalLog` | `false` | boolean | Record projections, searches, gets |
| `retrievalLogDays` | `14` | 1..365 | Retrieval log retention |
| `searchLexicalWeight` | `1.5` | 0..100 | Weight of lexical match in search score |
| `searchRelevanceWeight` | `0.01` | 0..100 | Weight of decayed relevance in search score |

Additional hard limits: projection/search scans consider at most 1,000 visible facts per query; near-duplicate checks return up to 3 candidates; the traces and retrievals API endpoints default to 100 rows (maximum 500). The REST routes for pins, facts, promotions, traces, and retrievals are listed in the [Knowledge API](/api/rest/knowledge/), and tool permission keys in [Permission gates](/tools/permissions/).
