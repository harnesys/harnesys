---
title: "Indexing"
order: 3
description: "How files are chunked, embedded, full-text indexed, tracked through job states, and rebuilt after settings change."
---

# Indexing

## Chunking

Indexing reads each allowed text file as UTF-8, computes a SHA-1 hash of the raw content, collapses all whitespace runs to single spaces, trims, and splits the text into chunks of **1200 characters** with **150 characters of overlap**:

- If the normalized text is empty, no chunks are written (the file is still marked `indexed` with `chunkCount: 0`).
- If the text is 1200 characters or shorter, it becomes one chunk.
- Longer text is sliced by character offset; each chunk is trimmed; the next chunk starts `end - 150` characters, never less than `start + 1`.
- The chunk title is the file's basename. The chunk ID is a SHA-1 of `orgId`, `sourceId`, URI, chunk index, and text, so identical chunk text at the same position is stable.

```mermaid
flowchart LR
  File["Allowed text file"] --> Hash["SHA-1 content hash and whitespace normalization"]
  Hash --> Split["Split into 1200-character chunks with 150-character overlap"]
  Split --> Embed{"Backend vector?"}
  Embed -->|"yes"| Vec["Embed chunks in batches of 64"]
  Embed -->|"no"| Insert["Delete old file chunks and insert new chunks"]
  Vec --> Insert
  Insert --> FTS["Full-text index updated with the inserted chunks"]
  Insert --> FileRow["Update file row: hash, mtime, chunk count and status"]
```

Each file row stores `mtimeMs`, `sizeBytes`, `contentHash`, `chunkCount`, `status`, `skipReason`, `lastError`, and `updatedAt`. During a full reindex (`force: true`), every indexable file is re-read and re-chunked. During a watch/incremental pass, a file whose hash and mtime are unchanged is skipped unless the source is on the vector backend and the URI is missing embeddings.

Re-indexing a file deletes its existing chunks and inserts the new set inside the org transaction, then updates the file row. Files that fail are marked `error` with the message truncated to 500 characters; they do not stop the rest of the job.

## Embeddings

The default backend is `fts`; no embedding calls happen for it. With `backend: "vector"`:

1. The source settings must name both `embedProvider` and `embedModel`. The API rejects partial pairs (`embedProvider and embedModel must both be set or both be null`) and rejects `vector` without both (`vector backend requires embedProvider and embedModel; set both explicitly`).
2. The provider must be enabled with a valid driver, and the named model must exist in that provider with `kind: "embed"`. `StudioEmbeddings` resolves the model by provider name and model name; if no model resolves, vector indexing and vector search fail with `knowledge vector backend needs an embeddings model; use backend "fts" or configure embed model` (the vector search error wording is `knowledge vector search needs an embeddings model; use backend "fts" or configure embed model`).
3. Chunks are sent to the embedding model in batches of 64; each call is recorded in the usage ledger with kind `embed` and purpose `knowledge.embed`, so it counts in [usage](/models/usage/) and costs.
4. Vectors are stored alongside an embed reference string `<provider>/<model>`. The model name and provider come from the source settings.
5. A full reindex fails up front if the embeddings model is unavailable, before scanning files. Incremental watch passes skip embedding work when embeddings are unavailable and log the skip.

Embeddings call the configured provider over the same drivers used for chat (`openai`, `openai-compatible`, `ollama`, `ollama-cloud`, `google`, `mistral`, `alibaba`/`qwen`, `openrouter`, `groq`, `together`, `nvidia`, `deepseek`, and others that expose an embedding model). There is no separate local-only path.

### Stale vectors

Vector search only compares chunks whose stored embed reference matches the reference of the current query embedding. When the embed model changes, existing chunks keep the old reference:

- `GET .../knowledge/index-state` returns `stale: true` when the backend is `vector`, a model is resolvable, and at least one chunk has a different embed reference.
- The status panel shows **Embed model changed since indexing — vectors are from an older model. Run Reindex all to rebuild them; search may skip or reject stale chunks until then.**
- A vector search with no matching chunks and only foreign or missing vectors throws a validation error rather than returning misleading empty results. Run **Reindex all** after changing the model.

## Full-text index

Every inserted chunk is written to the chunk store and made searchable by the database's full-text index:

- **SQLite:** an FTS5 virtual table (`knowledge_chunks_fts`) joined to `knowledge_chunks` by row id. Search orders by `bm25(knowledge_chunks_fts)` ascending (lower is better) and returns `score = -rank`.
- **Postgres:** a `search_vector` column on `knowledge_chunks` is searched with `websearch_to_tsquery('simple', …)` and ranked with `ts_rank_cd` descending.

The query string is split on non-letter/non-digit/underscore characters; each token is quoted and joined with `OR`. Empty token lists return no hits. The full-text index is used when the source backend is `fts`; it is not combined with vector results in one query.

## Jobs and status

Index state is stored per source in `knowledge_index_state` and exposed at `GET /orgs/:orgId/sources/:sourceId/knowledge/index-state`. A source with no row reports `status: "idle"` with zero counters and no timestamps.

| Field | Meaning |
| --- | --- |
| `status` | `idle`, `running`, or `error` |
| `phase` | `scan` while scanning roots, `index` while indexing files, `watch` during incremental drain, `null` otherwise |
| `processed` / `total` | Files handled / files discovered in the current run; the UI progress bar uses `processed / total` |
| `currentUri` | File currently being indexed while running; cleared between files |
| `lastError` | Error message (truncated to 500 chars), or `cancelled`; cleared when a new run starts |
| `startedAt` / `finishedAt` | ISO timestamps of the current/last run |
| `stale` | Vector backend has chunks with a different embed reference |

File status counts (`KnowledgeStats.filesByStatus`) are `pending`, `indexed`, `skipped`, and `error`, with `chunkCount` as the total chunk count. The **Files** panel filters by these statuses and shows `chunkCount` per file; skip reasons and errors appear as muted text or tooltips.

State changes are streamed to the UI so progress updates live while a run is active; the index status card shows status, processed/total, current file, phase, elapsed time, chunk count, the stale warning, and the last error.

## Rebuild

**Reindex all** starts a full rebuild (see [Knowledge sources](/knowledge/sources/) for the full-job steps). It:

- Re-reads every allowed file under the current roots (or entire source).
- Replaces chunks for every file, re-embedding only in vector mode.
- Recomputes the file hash and chunk count.
- Removes file rows no longer seen and orphan chunks when the job is not cancelled.
- Clears `lastError` and sets `finishedAt`.

A full reindex does not delete the old chunks at the start; the UI shows the previous chunk count as `old: N chunks` while the job runs and replaces files one by one. If you press **Cancel**, the job stops and the state ends as `idle` with `lastError: "cancelled"`; partially rebuilt files remain on the new content and untouched files keep their old chunks.

For a quick recovery path when only one file changed, enable **Watch** and save the file, or rely on the per-file index run from the current hash/mtime. See [Search and retrieval](/knowledge/search/) for query behavior and [Troubleshooting knowledge](/troubleshooting/knowledge/) for common indexing failures.
