---
title: "Search and retrieval"
order: 4
description: "Full-text and vector search behavior, scope filters, hit fields, agent retrieval, error handling, and ranking knobs."
---

# Search and retrieval

## Full-text and vector backends

Search uses exactly one backend per source, selected by the source's **Backend** setting. There is no hybrid fusion: a source is either `fts` (default) or `vector`.

| Backend | Query handling | Ranking | Returns |
| --- | --- | --- | --- |
| `fts` | Tokens split on non-letter/non-digit/underscore, each quoted, joined with `OR` | SQLite FTS5 `bm25` (lower is better, score negated) or Postgres `ts_rank_cd` (higher is better) | Chunk hits with text, title, URI, score |
| `vector` | Query is sent to the source's embed model; the query vector is compared with chunk vectors | Cosine similarity, highest first | Chunk hits with text, title, URI, similarity in `score` |

Full-text search matches tokens individually with OR, so a multi-word query returns chunks matching any token, ordered by relevance. Stop words and tokenization behavior come from the database (`simple` configuration in Postgres; SQLite FTS5 defaults). There is no stemming or synonym expansion.

Vector search behaves as follows:

- If the source's settings do not resolve to an available embed model, search throws `knowledge vector search needs an embeddings model; use backend "fts" or configure embed model`.
- Chunks whose stored embed reference differs from the current query model are ignored. Chunks with no embedding are ignored.
- If no hit is found and the source has foreign-model chunks or missing-vector chunks, the search throws a validation error naming the problem instead of returning an empty list. In that case rebuild the index (see [Indexing](/knowledge/indexing/)).
- Vector scoring is computed over the source's chunks in the org database (SQLite loads and scores in memory; Postgres uses a `vector` column with `<=>`).

Scores are not comparable across backends or sources; treat them as ordering within one result set.

## Scope filters

Both per-source and organization search accept `query` and `limit`; the organization endpoint adds `sourceId` and `dir`:

| Parameter | Behavior |
| --- | --- |
| `query` | Required, trimmed, non-empty string. |
| `limit` | Positive integer, maximum 100. Per-source API default is 5; organization search default is 50. |
| `dir` | Organization search only. Optional folder filter. Normalized by trimming, converting `\` to `/`, removing a leading `./` and leading/trailing slashes. Empty or `.` becomes no filter. Only chunks whose URI starts with `dir/` match. |
| `sourceId` | Organization search only. Restricts the search to one source if it is visible on the current host surface. |

Organization search (`GET /orgs/:orgId/knowledge/search`, used by the **Semantic Search** dialog) resolves targets as the sources visible to the surface host, optionally narrowed to `sourceId`. It searches source by source, appends hits, and stops when the remaining limit reaches zero, setting `truncated: true`. It also sets `truncated` when a source returned at least as many hits as requested. A source that throws is recorded in `errors: [{ sourceId, sourceName, message }]` and search continues with other sources; sources with failures are listed in the dialog (`<name> unavailable`).

```mermaid
flowchart TD
  Q["Organization search query"] --> T["Visible sources, optionally filtered by sourceId"]
  T --> Loop["For each source while remaining limit is above zero"]
  Loop --> Search["Search one source with its configured fts or vector backend"]
  Search --> Ok{"Search succeeded?"}
  Ok -->|"no"| Err["Record sourceId and sourceName in errors, continue"]
  Ok -->|"yes"| Hits["Append hits with sourceId and sourceName and reduce remaining limit"]
  Hits --> Trunc{"Remaining limit zero or source returned requested count?"}
  Trunc -->|"yes"| Tr["truncated: true"]
  Trunc -->|"no"| Loop
  Err --> Loop
```

Per-source search (`GET /orgs/:orgId/sources/:sourceId/knowledge/search`, params `query` and `limit` only) validates that the source exists and returns `KnowledgeHit[]`; it has no folder filter, no cross-source aggregation, and no partial-error envelope.

## Semantic Search dialog

Open **Semantic Search** from the source root menu or **Semantic Search in Folder** from a folder menu (the `project-semantic-search` / `folder-semantic-search` / `folder-project-semantic-search` actions). The dialog:

- Debounces input by 250 ms and queries the org search endpoint with `sourceId` (or all sources) and optional `dir`.
- Offers a **Search scope** selector (**All sources** or a source) and a removable folder-scope chip.
- Shows hit count with `+` when truncated, a spinner while fetching, and per-source errors.
- Lists hits with source name (when searching all sources), title/URI, and snippet text. Opening a hit opens the file in the editor at the hit's `uri` within its source.
- Keyboard: `ArrowDown` / `ArrowUp` move selection, `Enter` opens the active hit.

The per-source **Knowledge** tab includes a smaller **Semantic search** input that calls the per-source endpoint with a 300 ms debounce and lists the title (or URI/id) and a three-line snippet. It shows `N hits`, `Type to search this source index.`, or the API error message; the label says semantic search, but it uses whichever backend the source is configured for.

## Agent retrieval

The `knowledge-memory` pack exposes three read tools. They are present only when the run has at least one shared source (`ctx.scope.sourceIds.length > 0`). A subagent thread's shared sources are the parent's sources, each at the narrower of the parent and delegate levels, plus sources shared only with the delegate at the delegate's level (default edit). A delegate whose list is empty still receives the parent's sources:

| Tool | Input | Behavior |
| --- | --- | --- |
| `knowledge` | `action` `search` or `read`, plus the fields of that action | Same search and read operations as the two tools below. |
| `knowledge_search` | `query`, optional `sourcePath`, optional `limit` | Searches the selected shared source, or the first shared source with an indexed corpus. Default limit is the pack's `topK` (default 5). Returns the backend's hits. |
| `knowledge_read` | `id`, optional `sourcePath`, optional `offset`, optional `maxChars` (1..100000) | Reads the full stored chunk/document text by id from the owning source. Default returns the whole text; `offset`/`maxChars` return a slice with `totalChars`, `offset`, and `nextOffset` when more remains. |

Failure modes are explicit tool errors rather than silent empty results:

| Code | Cause | Message tells the agent to relay |
| --- | --- | --- |
| `KNOWLEDGE_NOT_CONFIGURED` | No source shared with the run | Open source → share with agent → enable indexing → reindex |
| `KNOWLEDGE_SOURCE_NOT_SHARED` | Explicit `sourcePath` is not among shared sources | Share that source with the agent |
| `KNOWLEDGE_SOURCE_NOT_INDEXED` | Shared source(s) have no chunks yet | Add roots or enable entire source, then reindex |
| `KNOWLEDGE_READ_UNSUPPORTED` | Port has no `read()` | Document reading unavailable for this port |

`sourcePath` must match the absolute source root from `source_list` / `sources` action `list` after trailing-slash and NFC normalization. Worktree paths are rejected; use `grep`/`glob` for worktree files. An empty result from a successfully selected indexed source means "indexed, no matches". The pack instructions tell the agent to cite document identifiers when reporting findings. The tools are subject to ordinary permission policies; see [Tools reference: knowledge](/tools/reference/knowledge/) and [Permission gates](/tools/permissions/).

## Tuning

Available tuning changes are deliberately narrow:

- **Backend** — choose `fts` for no embedding cost and keyword matching, or `vector` for semantic similarity with the configured embedding model. Reindex after switching.
- **Embed model** — per source, chosen from models attached with `kind: "embed"`. It must be pinned as provider + model whenever vector is used. Changing it makes existing chunks stale.
- **Roots / entire source / ignore files** — reduce what is chunked; large generated files are the usual cause of long vector jobs. Add them to `.harnesysignore`.
- **Top K and limits** — `knowledge-memory` pack `topK` (default 5) caps `knowledge_search` hits; `limit` in the tool overrides per call. Org search defaults to 50 and caps at 100.
- **File size / extension** — fixed limits; split large documents or keep only the relevant roots.

Memory retrieval has its own ranking knobs (`searchLexicalWeight`, `searchRelevanceWeight`, `decayHalfLifeDays`, `minScore`, `topRatio`, `k`) under the agent memory policy; those do not affect knowledge search. See [Agent memory](/knowledge/agent-memory/).
