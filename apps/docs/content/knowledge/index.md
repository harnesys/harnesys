---
title: "Knowledge overview"
order: 0
description: "How Harnesys indexes files from sources and serves knowledge search to agents and the Semantic Search dialog."
---

# Knowledge overview

## What knowledge is

Knowledge is a searchable index built from the files of a **source** (an attached folder, repository, or cloud drive). Each organization stores its own index rows and chunk text in its database (SQLite or Postgres); the files themselves stay on the host that materialized the source.

The index is separate from [agent memory](/knowledge/memory/). Knowledge is a document corpus searched with the `knowledge` tool (`action` `search` or `read`) or the older `knowledge_search` and `knowledge_read` tools, or the Semantic Search dialog. Memory is per-agent pins and curated facts with background consolidation and promotion. Searching knowledge never queries memory facts, and memory retrieval never reads knowledge chunks.

An organization can index many sources independently. Each source has its own settings, roots, file inventory, index state, and chunks. Nothing is shared between sources except the organization's providers and models.

## Roots vs sources

A **source** is the unit of file access and indexing: a folder, Git repository, or add-on cloud mount attached in the workspace. A **source root** is a relative path inside that source that the index should scan. Settings and state are scoped to `(org, source)`:

| Concept | Scope | What it controls |
| --- | --- | --- |
| Source | Org workspace item | Materialized content root, capabilities, agent sharing |
| Knowledge settings | One per source | Entire source vs selected roots, backend, embed model, watch |
| Knowledge root | Path inside one source | A relative folder or file to include; can be toggled or removed |
| Index state | One per source | Running/idle/error status, progress, current file, last error, stale flag |
| File record | One per URI | `pending`, `indexed`, `skipped`, or `error`, with chunk count and skip/error reason |
| Chunk | One per text slice | Text, URI, title, score, and optionally an embedding |

Indexing is available only on sources whose capabilities include `knowledge`. Host-bound sources on the local host and `addon-cloud` sources support it. Host-bound sources on another host and SSH sources do not; the reindex request is rejected with a capability error. Cloud add-on sources are mirrored locally before indexing. See [Knowledge sources](/knowledge/sources/).

## Retrieval pipeline

```mermaid
flowchart LR
  A[Source files] --> B[Scan roots or entire source]
  B --> C{Skip rules}
  C -->|skip| D[File record: skipped]
  C -->|index| E[Chunk text 1200 chars, 150 overlap]
  E --> F[Write chunks and file hash]
  E --> G{wantVector}
  G -->|yes| H[Embed batches of 64]
  H --> I[Store vectors with model ref]
  G -->|no| J[Full-text index only]
  J --> K[Search]
  I --> K
  K --> L[Agent tools or Semantic Search]
```

1. **Scan.** A full reindex collects either the enabled roots or the whole source (`entireSource`). Every visited path becomes a file row, including skipped paths with a reason.
2. **Filter.** Ignore files (`.gitignore`, `.harnesysignore`), binary/unknown extensions, oversize files, and built-in safety names are recorded as skipped. See [Knowledge roots](/knowledge/roots/).
3. **Chunk.** Indexable text files are whitespace-normalized and sliced into 1200-character chunks with 150-character overlap, stored with a content hash and modification time.
4. **Embed (optional).** With `backend: "vector"`, chunks are embedded in batches of 64 using the source's configured embedding model and stored with a `provider/model` reference.
5. **Search.** With `backend: "fts"` (the default), search uses SQLite FTS5 BM25 or Postgres `ts_rank_cd`. With `backend: "vector"`, the query is embedded with the same model and ranked by cosine similarity. See [Search and retrieval](/knowledge/search/).

A successful full reindex also removes file rows that no longer exist under the scanned roots and deletes orphan chunks. Cancelling stops the current job and marks the state with `lastError: "cancelled"`.

## Scopes

Knowledge has three visible scopes:

- **Per-source index.** Settings, roots, files, and search endpoints are addressed by `(orgId, sourceId)`. The source settings dialog tab **Knowledge** edits these values, and `GET /orgs/:orgId/sources/:sourceId/knowledge/*` serves them.
- **Agent run scope.** The `knowledge-memory` pack exposes `knowledge`, `knowledge_search` and `knowledge_read` only when the run has at least one shared source. A subagent thread's shared sources are the parent's sources, each at the narrower of the parent and delegate levels, plus sources shared only with the delegate at the delegate's level (default edit). A delegate whose list is empty still receives the parent's sources. The corpus is the intersection of those sources with what the run host can materialize. Omitting `sourcePath` picks the first shared source whose index has at least one chunk; an explicit `sourcePath` must be a shared source root with indexed chunks. Sources that are shared but unindexed, or missing a local path (SSH, another host, unmaterialized, legacy layout), produce actionable errors instead of empty hits.
- **Organization search scope.** The Semantic Search dialog searches every source visible on the current host surface, optionally filtered to one source and a subfolder path. Hits from different sources are concatenated in source order up to the limit (default 50, maximum 100 per API call). The response carries `truncated` and per-source `errors`; one source failing does not hide hits from another.

## Where knowledge is configured

- **Source settings → Knowledge** (open a source's settings dialog, then the **Knowledge** tab) contains the settings, roots, index status, file inventory, reindex/cancel controls, and a per-source search box. The tab is hidden for sources without the `knowledge` capability.
- **Semantic Search** is available from a source root menu (**Semantic Search**) or a folder menu (**Semantic Search in Folder**), and from the project sidebar search entry.
- **Agent Memory policy → Memory** on a model-bearing agent shows the semantic index status and a **Reindex** button for that agent's memory facts; that is memory, not knowledge. See [Agent memory](/knowledge/agent-memory/).
- **Settings → Memory** holds organization-wide memory pins, triage rubric, and the background pass. See [Organization memory](/knowledge/org-memory/).

Agent configuration for knowledge is the `knowledge-memory` pack `topK` setting (default 5) and the agent's shared sources (`Sources` tab, **Read** or **Edit**). Permissions for the knowledge and memory tools follow the ordinary tool policy keys (`tool:knowledge`, `tool:knowledge:search`, `tool:knowledge:read`, `tool:knowledge_search`, `tool:knowledge_read`, `tool:memory_read`, `tool:memory_write`, `tool:pin`) described in [Permission gates](/tools/permissions/).

## Page map

| Page | Covers |
| --- | --- |
| [Knowledge roots](/knowledge/roots/) | Relative roots, file types, ignore rules, skip reasons |
| [Knowledge sources](/knowledge/sources/) | Source capability rules, add-on knowledge sources, sync and limits |
| [Indexing](/knowledge/indexing/) | Chunking, embeddings, full-text index, job states, rebuild |
| [Search and retrieval](/knowledge/search/) | Full-text and vector search, filters, hits, errors, tuning |
| [Project knowledge](/knowledge/project/) | Per-source settings and how an agent reaches a corpus |
| [Memory overview](/knowledge/memory/) | Knowledge vs memory, scopes, policy model |
| [Organization memory](/knowledge/org-memory/) | Model pins, background passes, triage, rubric, monitoring |
| [Agent memory](/knowledge/agent-memory/) | Pins, facts, episodes, promotion, decay, policy limits |
