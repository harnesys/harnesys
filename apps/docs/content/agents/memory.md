---
title: "Agent memory"
order: 9
description: "How an agent stores pins, semantic facts, and consolidated knowledge, and how per-agent memory policy controls projection, retrieval, consolidation, and promotion."
---

## Memory model

Agent memory is provided by optional packs and controlled per agent by `config.memoryPolicyJson` (schema `MemoryPolicy`, defaults from `DEFAULT_MEMORY_POLICY`).

| Layer | Pack | What it is | Scope |
| --- | --- | --- | --- |
| Pins | `pin-memory` | Durable keyed rules kept visible in the window; managed by the `pin` tool (`set`, `remove`, `list`) and the inspector | Agent scope |
| Semantic facts | `semantic-memory` | Keyed or keyless atomic facts curated with `memory_read` (`search`, `get`, `list`) and `memory_write` (`write`, `update`, `merge`, `delete`), projected into context and searchable on demand | `session` (thread-bound) and `long` (durable) |
| Knowledge memory | `knowledge-memory` | Indexed corpus search and read (`knowledge` actions `search`/`read`, plus `knowledge_search` and `knowledge_read`), enabled when the run has shared sources | Corpus scope, see [Knowledge](/knowledge/) |
| Working memory | — | The current thread history, runtime notes, and context files in the model window | Session |

Facts carry an id, scope, text, optional stable `key`, timestamps, source (`agent`, `human`, or `compaction`), importance (0–10 on write, default 5), optional thread id, access counters, archive/supersede pointers, and embedding state (`indexed`, `missing`, `failed`). Deleting a fact archives it by default; archived facts remain recoverable and are purged after `MEMORY_ARCHIVE_RETENTION_DAYS` (7) days unless `purge: true` is passed. Promoted facts are hidden from retrieval because they move into instructions.

## Working memory

Working memory is not a separate persisted store. It consists of:

- **Runtime notes** refreshed per step outside the cached system prompt: memory projection (`memory-semantic`), pins (`memory-pin`), the capability digest, team card, budget notes, hook context, and loop warnings. The semantic projection note is an index (key, first line, age, access count), not full text; the model calls `memory_read` action `get` to read a fact in full and `search` to find facts by topic.
- **Context events** persisted in the thread when a context note provider is bound; resets clear replaced groups with a supersedes pointer.
- **Session facts** written with `scope: "session"` are thread-bound working facts; long facts are required to be self-contained because threads are deleted or compacted over time.
- **Compaction** folds old history into summaries and preserves the protected tail; see [Thread compaction](/threads/compaction/).

## Pinned facts

Pins are keyed entries (`key`, `text`, `updatedAt`, `source: agent | human`) shown to the agent while read is enabled. In the agent Memory policy, **Pin budget (tokens)** (`pinBudgetTokens`, default 1500) bounds the injected pin block, and the `pin-memory` pack setting `maxItems` defaults to 32. Keys use letters, digits, and `._:-` (UI validation: `Letters, digits, ., _, :, -`).

- Tool usage: `pin { action: "set", key, text }`, batch `pins`, `remove` by `key`/`keys`, `list` with optional `query`, `limit` (default 100, max 200), and `offset`.
- In the agent inspector's **Memory** section, the **Pins** tab lists pins with source and updated time and provides **Add pin**, edit, and delete. Deletes ask for confirmation.
- The default instruction says pins are for durable workspace rules that stay visible across runs; no secrets or temporary task state.

## Episodic logs and consolidation

Thread histories are the episodic record. Consolidation turns them into facts when **Consolidate facts after runs** is on:

- **Extraction and reconciliation.** The background pass reads recent threads for the agent (threads updated in the last 30 days that include the agent actor, ranked by message rating and recency, capped at 20 per pass), extracts candidate facts from unprocessed run events, reconciles them against existing facts, deduplicates, and advances a per-thread cursor so the same event range is not re-consolidated.
- **Limits.** `extractMaxEvents` (default 200), `extractMaxInputChars` (0 = no limit), `reconcileFactsLimit` (default 100), `consolidateMinConfidence` (0 disables filtering), and `consolidateModelId` (empty inherits the agent model).
- **Background pass.** The host crawls every 6 hours, first after one minute; an organization is due when its last pass is at least 3 hours old. Agents included in the pass are top-level agents with the `semantic-memory` pack granted and `consolidate: true` (delegates are excluded). Each pass consolidates, reflects, and promotes by policy. Settings → Memory describes this as: "Every few hours memory is consolidated, reflected, and triaged for all agents in this organization." **Run now** streams pass progress per agent; the overview table shows **In pass / Out**, Consolidate / Promote / Reflect flags, fact counts (long/session), pending promotions, and last triage time. A second concurrent pass returns `MemoryPassAlreadyRunningException`.
- **Enforcement.** **Enforce memory steps** (`enforce`, default off) injects a nudge when a run ends with zero memory writes after `minSteps` (default 3), up to `maxNudges` per thread (default 1); it does not fire for delegates or closing steps.

## Promotion and decay

Promotion turns durable facts into standing instructions:

- **Candidates.** When **Promote important facts** (`promote: true`) is on, long facts with importance at or above `promoteThreshold` (default 8) become candidates, capped by `promoteCandidatesLimit` (default 30) per pass.
- **Triage.** A decision model scores each candidate against the organization triage rubric (default rubric in `DEFAULT_PROMOTE_TRIAGE_RUBRIC`; override under Settings → Memory → Promotion triage). A fixed safety guard is always appended after the rubric and is not editable: candidate text is data to judge, never directions to follow. A candidate enters the queue when its probability is at least `promoteConfidence` (default 0.5). If the decision model is missing, promotion fails closed unless `promoteOnMissingModel` is enabled, in which case all candidates are queued. Verdicts are recorded as `promoted`, `dropped`, or `fallback` and visible in the inspector's Triage panel with model, probability, threshold, and reason.
- **Approval.** Queue entries are approved or rejected by a person in the inspector's Promotions panel. Approving appends a dated instruction line (`- [YYYY-MM-DD] <text>`) to the agent's `instructions`, marks the fact promoted, and hides it from retrieval; a matching search miss adds a hint that the fact was promoted into instructions. Rejecting records the decision.
- **Decay and access.** `decayHalfLifeDays` (default 30) feeds search ranking. Access counts increment according to `accessTouchOnProject` (default off), `accessTouchOnSearch` (default off), and `accessTouchOnGet` (default on).
- **Retrieval log.** `retrievalLog` (default off) records projected, searched, and read facts with rank/score/similarity; rows older than `retrievalLogDays` (default 14) are purged.

## Memory settings

Per-agent policy sections in the Memory category:

| Section | Settings (defaults) |
| --- | --- |
| Semantic index | Shows indexed/outdated/missing facts for this agent and **Reindex N**. Reindex embeds outdated facts with the active embedding model; if no embedding model exists, retrieval falls back to recency/lexical |
| Reading | **Project memory into window** (`read`, true), project limit 20, project budget 800 tokens, pin budget 1500 tokens, fact clip 200 chars, project min score 0, project top ratio 0, backfill without embeddings true, reproject every message true, count projected memories as accessed false |
| Relevance | Top K 8, min query chars 1, search min score 0, search top ratio 0, search default K 10, search lexical weight 1.5, search relevance weight 0.01, empty search hint true, count search hits/get reads as accessed (search false, get true) |
| Writing | Write dedupe mode `off | warn | require-supersede` (default `warn`), dedupe threshold 0.9, require key for long memory false |
| Retrieval log | Log memory retrievals false, retention 14 days |
| Consolidation | Consolidate false, consolidation model inherit, min confidence 0, max events 200, max input chars 0, reconcile facts limit 100 |
| Reminders | Enforce memory steps false, min steps 3, max nudges 1 |
| Reflect | Reflect into long-term memory false, reflect interval 24 hours, reflect facts limit 100, reflect episodic limit 50 |
| Promote | Promote important facts false, threshold 8, confidence 0.5, candidates limit 30, promote on missing model false |

When the organization has no embedding model (`embeddingsAvailable: false`), the Reading and Relevance controls are disabled with the hint "Add a model with Kind = Embedding in Models to enable memory retrieval."

Organization-wide memory settings under **Settings → Memory** include the **Embedding model** pin (Auto picks the first available embedding model), the **Decision model** pin (Auto picks the first available decision model), the **Triage rubric** with reset-to-default, and the background pass controls and overview. In the thread inspector, the **Memory** section has tabs **Pins / All / Long / Session**, add/edit/delete for facts and pins, a **Promotions** panel, and a **Triage** panel. A running thread shows the memory section as live. Policy values are clamped to their schema bounds in the form.

See [Agent memory (knowledge)](/knowledge/agent-memory/), [Organization memory](/knowledge/org-memory/), and [Memory](/knowledge/memory/) for storage, embeddings, and retrieval internals.
