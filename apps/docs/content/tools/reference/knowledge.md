---
title: "Knowledge and memory tools"
order: 12
description: "Reference for knowledge, knowledge_search, knowledge_read, pin, memory_read and memory_write."
---

# Knowledge and memory tools

Three packs expose memory surfaces, each its own group (`memory`): `knowledge-memory`, `pin-memory` and `semantic-memory`. Policy keys are `tool:<name>` with per-action overrides `tool:<name>:<action>` only where noted. For how memory is stored, extracted, promoted, decayed and budgeted, see [Agent memory](/knowledge/agent-memory/), [Memory](/knowledge/memory/) and [Org memory](/knowledge/org-memory/).

| Tool | Pack | Operations / side effect | Default gate | Policy |
| --- | --- | --- | --- | --- |
| `knowledge` | knowledge-memory | none / read | allow | `tool:knowledge`, `tool:knowledge:<action>` |
| `knowledge_search` | knowledge-memory | none / read | allow | `tool:knowledge_search` |
| `knowledge_read` | knowledge-memory | none / read | allow | `tool:knowledge_read` |
| `pin` | pin-memory | none / write (`list` read) | allow for `list`, ask for `set`/`remove` | `tool:pin`, `tool:pin:<action>` |
| `memory_read` | semantic-memory | none / read | allow | `tool:memory_read` |
| `memory_write` | semantic-memory | none / write | ask | `tool:memory_write` |

## Knowledge search

`knowledge`, `knowledge_search` and `knowledge_read` are exposed only when the run has at least one shared knowledge source (`scope.sourceIds.length > 0`). A subagent thread's shared sources are the parent's sources, each at the narrower of the parent and delegate levels, plus sources shared only with the delegate at the delegate's level (default edit). A delegate whose list is empty still receives the parent's sources. All three are read tools with group `memory`. `knowledge` is the action form (`search`, `read`) of the same operations; `knowledge_search` and `knowledge_read` stay for agents that already grant those names. `agents_get` reports these tools from the target agent's own shared sources, not from the caller's run.

### `knowledge`

One tool, two actions. `action` is required.

- `search` — same input and result as `knowledge_search`: `query` (required), optional `sourcePath`, optional `limit`.
- `read` — same input and result as `knowledge_read`: `id` (required), optional `sourcePath`, optional `offset`, optional `maxChars`.

A missing or unknown `action` is rejected. `search` without `query` and `read` without `id` are rejected. Policy keys are `tool:knowledge` and `tool:knowledge:search` / `tool:knowledge:read`.

### `knowledge_search`

Searches the indexed knowledge corpus of sources shared with this run. Input: `query` (string, required), optional `sourcePath` (absolute source root from `source_list` or `sources` action `list`; omitted searches the first indexed shared source; a worktree path is rejected — use `grep`/`glob` for worktree files), optional `limit` (integer ≥ 1; defaults to the pack `topK` setting, built-in 5). Returns search hits from the knowledge port (document/chunk ids, snippets and source references). An empty result means "indexed, no matches". Setup problems return a structured error instead of an empty list:

- `KNOWLEDGE_NOT_CONFIGURED` — knowledge is not configured;
- `KNOWLEDGE_SOURCE_NOT_SHARED` — the requested source is not shared with this run;
- `KNOWLEDGE_SOURCE_NOT_INDEXED` — the source is shared but not indexed.

Each error message lists the user-facing setup steps; the model is told to relay them rather than retry.

### `knowledge_read`

Reads a document by `id` (string required; id from a search hit), optional `sourcePath` (same rules as search), optional `offset` (integer ≥ 0, default 0) and `maxChars` (integer 1–100,000; omit to read to the end). Returns the full document by default; when `offset` or `maxChars` is supplied, the response includes `text`, `totalChars`, `offset`, and `nextOffset` when more text remains. The owning source must be shared with the run; missing setup returns the same actionable errors as `knowledge_search`. If the knowledge port has no `read()` method, returns `{ error: true, code: 'KNOWLEDGE_READ_UNSUPPORTED', message: ... }` (search hits still carry text).

## Pins and facts

### `pin`

Manages durable pinned rules that are projected into the agent window as a `memory-pin` note (bounded by `pinBudgetTokens` from the agent memory policy; the pack setting `maxItems` defaults to 32). Input requires `action` (`set`, `list`, `remove`).

| Action | Input | Result |
| --- | --- | --- |
| `set` | `key` + `text`, or `pins` batch of `{ key, text }` | Upserts pins (batch returns `{ records, failed: [{ index, key?, error }] }`). Empty batch throws `pins is empty`. |
| `remove` | `key`, or `keys` batch | Reports `removed`, `not_found` and per-key `failed` entries. Empty batch throws `keys is empty`. |
| `list` | optional `query` (case-insensitive over key and text), `limit` (1–200, default 100), `offset` (≥ 0, default 0) | Without any filter/limit/offset returns the raw pin array; with any of them returns a key-sorted envelope `{ items, count, total, offset, limit, nextOffset? }`. |

Unknown action throws an error naming `set, remove, list`. `sideEffectFor` makes `list` read (allow by default) and `set`/`remove` write (ask by default). The pack instructions say pins are for durable workspace rules across runs, not secrets or temporary task details.

### `memory_read`

Reads curated semantic-memory facts. Input requires `action` (`search`, `get`, `list`).

| Action | Input | Behavior |
| --- | --- | --- |
| `search` | `query` (required, non-empty after trim; empty throws `query is empty`), optional `k` (integer 1–50; default from policy `searchDefaultK` = 10), `minScore` (number 0–1; overrides policy), `scope` (`session` or `long`) | Returns `{ query, count, results: [summary] }`. A summary has `id`, optional `key`, `scope`, `size`, `updatedAt`, `accessCount`, `source`, `embedding` state (`indexed`/`missing`/`failed`), `firstLine` (≤160 chars), optional `promoted`, `archivedAt`, `supersededBy`, `score`, `similarity`. Vector search is used when an embedding model is configured; otherwise lexical + recency/access ranking applies. Empty results include a `hint` (`no relevant memories; try different words`, or a pointer to a promoted fact now living in agent instructions). |
| `get` | `id` or `key` (and `scope` when a key exists in both scopes) | Reads one fact in full; `memory fact not found: <ref>` if missing. Access touch and retrieval logging follow the agent memory policy. |
| `list` | optional `scope`, `limit`, `compact`, `includeArchived` | Lists facts; `compact: true` returns summaries without full texts; archived, superseded and promoted facts are hidden unless `includeArchived: true`. |

Promoted facts are hidden from search because they already live in agent instructions; a miss whose query matches a promoted fact returns a hint pointing to instructions instead of suggesting retries.

### `memory_write`

Curates semantic-memory facts. Input requires `action` (`write`, `update`, `merge`, `delete`). Facts are atomic, self-contained statements; do not store imperatives/directives or secrets.

| Action | Input | Behavior |
| --- | --- | --- |
| `write` | `scope` (`session` or `long`) + `text`, optional `key`, `importance` 0–10 (default 5), `supersedes` fact ids; or `facts` batch with the same fields per entry | Without a key inserts a new keyless record; with `scope+key` upserts (replaces that record and returns it). `supersedes` hides replaced facts in the same write. `facts` and top-level scope/text/key/importance/supersedes cannot be mixed (`Provide either scope/text/supersedes or facts, not both`). Batch returns records, embedding state and per-entry `failed`. |
| `update` | `id` or `key` (+ optional `scope`, `importance`) with `text`, or `updates` batch of `{ id?, key?, scope?, text, importance? }` | Updates texts; empty text or missing text with id/key throws; batch returns records and per-reference `failed`. |
| `merge` | `ids` non-empty, `key` non-empty, `text` | Upserts one keyed fact and supersedes all listed ids; all ids must belong to the same scope. Returns merged record, superseded ids and not-found ids. Empty `ids`/`key`/missing text throw. |
| `delete` | `id` or `key` (+ optional `scope`), or `ids` / `keys` batch, optional `purge` boolean | Archives by default (archived facts remain recoverable and are purged after `MEMORY_ARCHIVE_RETENTION_DAYS`, 7); `purge: true` deletes permanently. Returns `{ mode: 'archive' \| 'purge', deleted, not_found, failed }`. `id` and `ids` cannot be combined (`Provide either id or ids, not both`). |

Unknown action throws an error naming `write, update, merge, delete`. `memory_write` side effect is `write`, so its default gate is `ask`; `memory_read` default is `allow`.
