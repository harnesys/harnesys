---
title: "Knowledge roots"
order: 1
description: "Relative paths, entire-source mode, supported file types, ignore files, skip reasons, and what must happen after changing roots."
---

# Knowledge roots

## Setting roots

A knowledge root is a path inside a source that the indexer should scan. Paths are stored per source in `knowledge_roots` and listed in **Source settings → Knowledge → Roots** when **Entire source** is off.

- **Add root** opens a dialog with **Path** and an **Enabled** switch. The dialog accepts relative paths only; absolute POSIX paths (`/…`) and Windows drive paths (`C:\…` or `C:/…`) are rejected with `Use a path relative to the project`.
- Each row shows the path, an enable switch, and a remove button (with confirmation). Enabling or disabling upserts the same path; removing deletes the row.
- The server rejects an empty path (`path required`) and rejects any resolved path that escapes the materialized source directory (`knowledge root escapes project`) during scanning. A path that is a file is indexed as that single file; a folder is walked recursively.
- **Entire source** (`entireSource: true`) ignores the root list and scans the source root `.` instead. The roots list is hidden in the UI while entire-source mode is on, but stored roots are kept.
- With neither an enabled root nor entire source, **Reindex all** returns immediately with status `idle`, zero processed and zero total.

Roots are managed through `GET/PUT/DELETE /orgs/:orgId/sources/:sourceId/knowledge/roots`. A missing source returns `KnowledgeSourceNotFoundException`.

## File types

Only files whose extension is in the allowlist are indexed. Everything else is recorded as skipped with reason `binary_or_ext`.

| Extensions |
| --- |
| `.txt`, `.md`, `.markdown`, `.json` |
| `.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs` |
| `.css`, `.html`, `.htm` |
| `.yaml`, `.yml`, `.toml`, `.xml`, `.csv` |
| `.rs`, `.go`, `.py`, `.sh`, `.sql` |

Files larger than **2,000,000 bytes** are skipped with reason `too_large`. There is no content-based binary sniffing beyond the extension allowlist; a binary file with an allowed extension is read as UTF-8 text.

Indexed file metadata includes `uri` (POSIX path relative to the source root, NFC-normalized), `mtimeMs` truncated to milliseconds, `sizeBytes`, `contentHash` (SHA-1 of the raw file text), `chunkCount`, and the last error if indexing failed.

## Ignore rules

The walker applies ignores in this order and records the first matching reason:

1. **Safety names** — any directory or file with one of these basenames is skipped with reason `safety`: `node_modules`, `.git`, `.harnesys-mirror`, `.next`, `dist`, `build`, `.turbo`, `.cache`, `coverage`, `.harnesys`, and `.studio`.
2. **`.gitignore` layers** — the source root's `.gitignore` is loaded, then nested `.gitignore` files along the path to each root and inside walked folders. A match is skipped with reason `gitignore`.
3. **`.harnesysignore`** — the file at the source root is loaded and tested against each URI (with a trailing slash for directories). A match is skipped with reason `harnesysignore`.

The **Knowledge** tab shows a link to create `.gitignore` or `.harnesysignore` when that file is absent from the source root. Creating either writes an empty file into the source. The file inventory displays these reasons verbatim (`gitignore`, `harnesysignore`, `binary_or_ext`, `too_large`, `safety`), so skipped paths can be sorted out from the **Skipped** tab.

## Reindexing

Changing settings or roots updates rows immediately, but the existing index is not rebuilt automatically:

| Change | Effect on existing index |
| --- | --- |
| Add, enable, or remove a root | Rows change; run **Reindex all** to scan new paths and drop files outside the new root set. A full reindex deletes file rows and orphan chunks not seen in the new scan. |
| Toggle **Entire source** | Rows change; run **Reindex all**. |
| Change backend or embed model | Existing chunks remain until reindexed. Switching to `vector` requires an embed model; changing the model marks the state `stale` until a reindex rebuilds vectors. |
| Toggle **Watch** | Existing watch subscriptions sync immediately; no reindex is started by the toggle itself. |

Removing a root deletes only the root configuration row. Its previously indexed chunks stay searchable until a full reindex runs with the updated root set (or until files are deleted under watch).

While a full reindex is running, the **Cancel** button aborts the job and clears pending incremental paths. The state becomes `idle` with `lastError: "cancelled"`. A cancelled reindex does not run the missing-file and orphan-chunk cleanup that runs at the end of a completed scan. See [Indexing](/knowledge/indexing/).

## Scopes and visibility

Roots are strictly per source and per organization; there is no global root list and no inheritance between sources. The scanned root list is also used to filter incremental watch events: when **Entire source** is off, a changed path outside all enabled roots is ignored by the incremental drainer. Because root paths are resolved against the materialized source directory, a root cannot reference files outside that source even if the host filesystem allows relative symlinks.

Agent access is controlled separately from roots: sharing a source with an agent (**Agent editor → Sources → Read/Edit**) makes that source's indexed corpus available to `knowledge_search` and `knowledge_read`, regardless of which roots are enabled. See [Project knowledge](/knowledge/project/) and [Permission gates](/tools/permissions/).
