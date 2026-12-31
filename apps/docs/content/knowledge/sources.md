---
title: "Knowledge sources"
order: 2
description: "Which sources can be indexed, how add-on knowledge sources attach, how reindex and file watching sync the index, and the practical limits."
---

# Knowledge sources

## Sources

Knowledge indexing runs against a **source**: the workspace item created when a folder or repository is attached to the organization, or when a cloud drive is mounted through an add-on. A source owns its distribution (where the files live), its materialized content root on a host, and its capabilities.

The server exposes the `knowledge` capability only for sources that have a local materialized root:

| Distribution | `knowledge` capability | Notes |
| --- | --- | --- |
| `host-bound` on the local host | Yes | Scanned directly from the materialized folder/repository. |
| `host-bound` on another host | No | Use the host as a fleet node; the API rejects reindex with a capability error. |
| `addon-cloud` | Yes | Files are mirrored into a local source root by the add-on materializer before indexing. |
| `ssh` | No | Reindex is rejected; the remedy message suggests making the SSH host a fleet node. |

Every knowledge call first checks that the source exists in the organization; a missing source produces `KnowledgeSourceNotFoundException`. Indexing is configured per source in **Source settings → Knowledge** (or through the REST routes under `/orgs/:orgId/sources/:sourceId/knowledge`), and looked up per organization via `GET /orgs/:orgId/knowledge/index-states` and `index-configs`.

A source with indexing enabled is one where `entireSource` is true or at least one enabled root exists. The source index indicator in the project sidebar shows a database icon when indexing is enabled and a spinner while a watch run is indexing.

## Add-on knowledge sources

Add-ons can contribute **source kinds** (family `source-kind`). When an enabled add-on declares source kinds, its org detail page shows a **Knowledge sources** section listing each kind, the number of `attached` sources, an account warning if the kind has a required connection without a bound account, a picker to browse and attach a folder, and the **Mounted sources** list with **Refresh** and **Detach** actions per source.

Source kinds either mount a cloud folder or attach a Git repository:

- **Git mount (`mount: "git"`)** — the add-on lists entries that carry an HTTPS clone URL. Attaching creates a core Git source for that repository. Bundled example: the GitHub add-on's `github-repos` kind lists repositories from the installation. Once attached it behaves like any other Git source.
- **Cloud mount (default `cloud`)** — the add-on backend lists, downloads, uploads, and tracks changes in a remote folder. The host mirrors the remote tree into a local materialized source. Bundled example: the Google Drive add-on's `google-drive` kind. Google-native documents are exported during mirroring (Docs → `.docx`, Sheets → `.xlsx`, Slides and Drawings → `.pdf`); editable-only Google objects with no export target (for example Forms, Apps Script, Sites) are not mirrored.

Attaching a cloud source requires the add-on to be enabled in the organization, a resolvable account when the kind declares a connection, and the local host. Detaching removes the source and, depending on the detach dialog, its materialized files; detaching also deletes that source's knowledge settings, roots, file rows, and chunks. **Refresh** re-syncs the mirrored copy and reports a state (`ready`, `failed`, or an in-progress state) plus any conflicting paths; after a refresh, the knowledge index still needs a reindex or watch event to pick up changed files.

Source kind descriptors may declare `supportsRootMount` and `rootTitle`. The attach pickers use `supportsRootMount` to allow attaching the entire drive root and `rootTitle` as the root breadcrumb/name; both are passed through in the add-on source-kinds API. There is no `supportsSearch` descriptor field or per-kind search toggle. Knowledge indexing for attached sources uses the standard source materialization and indexing pipeline above. See [Add-ons](/integrations/addons/) and [Authoring add-ons](/integrations/addons/authoring/) for add-on installation and source backend contracts.

## Sync

Knowledge sync has two paths:

```mermaid
flowchart TD
  subgraph Full["Reindex all"]
    A["POST knowledge reindex"] --> B["Check source capability and resolve content root"]
    B --> C{"Vector backend with available embeddings model?"}
    C -->|"no when vector"| E["State error with lastError"]
    C -->|"yes or fts"| D["Scan enabled roots: file rows for indexable and skipped paths"]
    D --> F["Index files one by one: chunk, embed in vector mode, write chunks"]
    F --> G["Delete unseen file rows and orphan chunks"]
    G --> H["State idle with finishedAt"]
  end
  subgraph Watch["Watch"]
    W["File event from materialized content root"] --> W1{"Delete event?"}
    W1 -->|"yes"| W2["Delete file row and chunks immediately"]
    W1 -->|"no"| W3{"Under an enabled root or entire source?"}
    W3 -->|"no"| W4["Ignore URI"]
    W3 -->|"yes"| W5["Queue URI and index one changed file"]
  end
```

### Full reindex

**Reindex all** calls `POST /orgs/:orgId/sources/:sourceId/knowledge/reindex`. The server immediately marks the source `running` with phase `scan`, then queues a full job on that source's chain. A full job:

1. Checks the source capability and resolves the local content root. Missing, failed, absent, or legacy-layout materialization produces an error stored in `lastError` and returned to the caller.
2. For `vector`, verifies an embeddings model is available. If not, the state becomes `error` with `knowledge vector backend needs an embeddings model; use backend "fts" or configure embed model` and the request fails.
3. Scans each root (or `.`) and writes file rows for indexable and skipped paths.
4. Indexes indexable files one by one, updating `processed`, `total`, `currentUri`, and emitting progress to subscribers.
5. Deletes file rows not seen in the scan and orphan chunks, then marks the source `idle` with `finishedAt`.

Jobs on one source are serialized. Starting another full reindex while one is running resets the state to `running` and queues behind the current job. **Cancel** sets the job's cancel flag, aborts its controller, clears pending watch URIs, and finishes the state as `idle` with `lastError: "cancelled"`.

### Watch

When **Watch** (`watchEnabled`) is on, the server subscribes the source's materialized content root to the host file watcher. On a create/change event, the changed URI is enqueued (if it falls under an enabled root or entire-source mode); the incremental drainer indexes or re-indexes that single file. On delete events, the file row and its chunks are deleted immediately without re-indexing. Watch runs set the state phase to `watch` while draining and return to `idle` afterward.

Watch events are coalesced by the files watcher (40 ms). Watch subscriptions are restored on server start for sources with `watchEnabled`. If the source path is unavailable (not materialized on this host, SSH, etc.), watch is skipped and the reason is logged. Files changed while no watcher was running are picked up only by **Reindex all**.

## Limits

| Limit | Value |
| --- | --- |
| Indexed file extensions | `.txt`, `.md`, `.markdown`, `.json`, `.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs`, `.css`, `.html`, `.htm`, `.yaml`, `.yml`, `.toml`, `.xml`, `.csv`, `.rs`, `.go`, `.py`, `.sh`, `.sql` |
| Maximum file size | 2,000,000 bytes (`too_large` skip) |
| Chunk size / overlap | 1200 characters / 150 characters |
| Embedding batch size | 64 chunks per provider request |
| Search limit | API max 100 hits per request; default 5 for per-source search and 5 for `knowledge_search` (`topK`); org search default 50 |
| Indexed source capability | Local host-bound and `addon-cloud` only |
| Watched roots | Only files under enabled roots (or any file in entire-source mode) are incrementally indexed |

A source with no indexable files still stores `skipped` rows for ignored/binary/oversize paths, so the Files panel explains why nothing is searchable. See [Troubleshooting knowledge](/troubleshooting/knowledge/) for failure symptoms and fixes.
