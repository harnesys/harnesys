---
title: "Project knowledge"
order: 5
description: "Where per-source knowledge settings live, what each setting does, and how an agent reaches a source's indexed corpus."
---

# Project knowledge

## Per-project knowledge

In Harnesys a "project" in the workspace is a **source**: an attached folder, Git repository, or add-on cloud drive. Knowledge is configured per source and stored per organization, so the same folder attached in two organizations has two independent indexes.

Open a source's settings dialog (**Source settings**; the overlay title includes the source name, for example `docs · Source settings`). The dialog has two groups:

- **Source** → **General** — name, visibility, lifecycle.
- **Data** → **Git** — shown when the source has the Git capability; **Knowledge** — shown when the source's capabilities include `knowledge` (local host-bound sources and `addon-cloud` sources; hidden for remote-host and SSH sources).

The **Knowledge** tab contains four blocks:

1. **Knowledge index** settings — **Entire source**, the roots list (when not entire-source), **Watch**, **Backend**, and, for vector, **Embed model**; then **Reset** and **Save**.
2. **Status** — index status card with **Reindex all** or **Cancel**, progress, chunks, phase, elapsed time, current file, stale warning, and last error.
3. **Files** — tabs for **Indexed**, **Skipped**, **Error**, **Pending** with counts and per-file rows showing chunk count and skip/error reason.
4. **Semantic search** — a per-source query box listing matching chunks.

Settings are saved explicitly with **Save**; roots and toggles in the roots list save immediately. Adding or removing a root, changing **Entire source**, or changing the embed model does not rebuild the index until **Reindex all** (or a watch event for changed files).

## Settings

| Setting | Values / default | Effect |
| --- | --- | --- |
| `entireSource` | boolean, default `false` | Index every allowed text file under the source root. When off, only enabled roots are scanned. |
| `backend` | `fts` (default) or `vector` | Search mode for this source. `vector` requires an embed model and triggers embeddings during indexing. |
| `embedProvider` / `embedModel` | provider name + model name, default both `null` | Embedding model for vector chunks and vector queries. Must be set together or both null; vector rejects missing values. |
| `watchEnabled` | boolean, default `false` | Subscribe the materialized source root to the file watcher and incrementally index changed files under enabled roots. |
| `roots` | list of `{ path, enabled }` | Relative folder/file paths scanned when `entireSource` is off. |

The UI blocks saving `vector` without an embed model and highlights the field with **Pick an embed model before saving the vector backend.** The server independently enforces the same rule. When the backend is `fts`, the embed model selection is hidden.

Settings are read and written at `GET/PUT /orgs/:orgId/sources/:sourceId/knowledge/settings`. Validation errors are returned as knowledge validation errors (both in the UI toast **Failed to save settings** and in API responses).

## Agent use

For an agent to use a source's knowledge:

1. The source must be attached in the workspace and materialized on the host where the agent runs.
2. The source must be shared with the agent in the agent editor's **Sources** tab. The row toggle offers `—`, **Read**, and **Edit**; sharing adds the source id to `sharedSourceIds` (the source-level access level is stored in `sourceLevels`). All agents can already work in the org workspace; knowledge tools specifically iterate the agent's shared source ids.
3. The source must have been indexed at least once (at least one chunk). Sharing alone returns `KNOWLEDGE_SOURCE_NOT_INDEXED`.
4. The agent must have the `knowledge-memory` pack enabled. Its settings expose `topK` (default 5, the default search hit limit) and its instructions tell the agent to search then read (`knowledge` actions `search`/`read`, or `knowledge_search` then `knowledge_read`) and cite document identifiers.

The agent runtime resolves the corpus at run time from the run's capability scope: every shared source id is resolved to an agent source view on the run host. Local sources report an absolute source path; inaccessible ones report `pathUnavailable` (`ssh`, `other-host`, `not-materialized`, or `legacy`). Search and read only select a source that the run host can materialize and whose index has chunks. A worktree path is not accepted as `sourcePath`; knowledge tools search the source root corpus, not uncommitted worktree files.

The `knowledge-memory` pack is optional; without it the agent has no knowledge tools even if the source is shared and indexed. Without any shared source the pack registers no tools and no instructions at all. A subagent thread's shared sources are the parent's sources, each at the narrower of the parent and delegate levels, plus sources shared only with the delegate at the delegate's level (default edit). A delegate whose list is empty still receives the tools when the parent shares an indexed source.

## Source lifecycle effects

- **Detaching a source** cancels its index job, stops its watcher, and deletes its knowledge chunks, files, roots, settings, and index state, together with the source record. The confirmation dialog asks about deleting materialized files separately.
- **Relocating a source** stops its watcher, cancels a running index job, and updates the materialized path; it is rejected while worktree runs or terminal sessions are open. Run a reindex if the content changed.
- **Reindexing** is rejected with a capability error when the source lacks `knowledge` (SSH hosts get a remedy suggesting making the host a fleet node).

For related workspace behavior see [Projects](/workspace/projects/) and [Project settings](/workspace/project-settings/). For API endpoints see the [Knowledge API](/api/rest/knowledge/).
