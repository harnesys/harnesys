---
title: "Search"
order: 9
description: "Find in Files, semantic search, in-thread message search, the content search API, and the smaller sidebar and agent search tools."
---

## Find in files

**Find in Files** is a text search across source files. Open it from:

- The Sources section actions menu → **Find in files** (search all visible sources).
- A project or folder context menu in the Sources tree, which pre-scopes the search (or replace) to that source and optionally that folder.
- `Mod+Shift+F` for find, `Mod+Shift+R` for replace, scoped to the selected folder in the Sources explorer or the focused project.

The dialog has:

- A query field with toggle buttons for **case-sensitive**, **whole word**, and **regular expression** matching. Typing is debounced by 250 ms.
- In replace mode, a replacement field with **Replace** (current hit) and **Replace All** actions. Replace All first runs a dry run and asks **Replace N matches in M files?** with **Replace** / **Cancel** before writing. A single replace asks no confirmation. After a replace, the result list drops the replaced hits and invalidates file, source, and preview caches.
- A **Search scope** selector listing **All sources** and each project, plus a folder chip when the dialog was opened from a folder. Clearing the folder chip widens the scope back to the source.
- A **File mask** field for comma-separated patterns such as `*.ts, *.tsx`, with a **Common file types** popover of common extensions. Masks are matched by the server against file paths.
- A result list grouped by file with line and column matches. Arrow Up/Down moves the selection and Enter opens the hit in the editor at that line and column.
- A resizable preview pane for the selected file and match.
- A header summary such as "12 matches in 3 files" or "No matches" with a `+` suffix when results are truncated.

The search runs through the content search API, which reads only the sources visible to the caller. If one source fails, the response still returns the other sources' results and lists the failed sources in the scope row ("<source> unavailable").

Limits enforced by the request schema and content layer:

| Limit | Value |
| --- | --- |
| Query length | 1–200 characters |
| Folder path | 400 characters |
| File mask | 200 characters |
| Replacement text | 1,000 characters |
| Matches per search | 500 by default, up to 1,000 with `limit` |
| Maximum searched file size | 2,000,000 bytes |
| Maximum line length recorded for a match | 400 characters |
| Replace targets per request | 1–1,000 |

## Semantic search

**Semantic Search** searches the organization's indexed knowledge rather than raw file text. Open it from:

- Sources section actions → **Semantic search**.
- A project or folder context menu, which pre-scopes the search to that source and folder.

The dialog has:

- A query field with a 250 ms debounce: "Search indexed knowledge across sources".
- **Search scope** selector (**All sources** or a project) and an optional folder chip.
- A result list with keyboard navigation (Arrow Up/Down, Enter opens). Results show a hit summary ("N hits" / "No hits", with `+` when truncated) and include the source name when searching all sources.
- Double-clicking a hit, or pressing Enter on the selected hit, opens the returned file URI in the editor. Hits without a URI are ignored.

Requests default to a limit of 50 hits. Sources that fail to answer are reported in the scope row as unavailable, with per-source messages in the tooltip. Indexing, embeddings, and what is searchable are covered in [Search and retrieval](/knowledge/search/) and [Indexing](/knowledge/indexing/).

## Thread transcript search

Each thread header has a magnifier button next to the page actions menu. Clicking it turns the button into a **Search messages** input with a popover below it:

- Typing searches people messages and final answers of completed runs in that thread using full-text matching (all terms must match; the last term is a prefix, so results narrow as you type). Tool outputs and journal-only events are not searched.
- Results appear as compact cards with the author (or **You** / **Agent** fallback) and a highlighted multi-line snippet.
- Clicking a card or pressing Enter on the selected hit jumps to that message in the transcript, loading the surrounding history window when needed, scrolling it into view, and briefly highlighting it. Arrow Up/Down moves the selection; Escape or clicking outside closes the search.
- Search requests are debounced by 200 ms and return newest-first hits with `hasMore` when the limit is reached.

The same full-text index backs `GET /api/orgs/:orgId/threads/:threadId/search?q=&limit=` and the agent `threads_search` tool; see [Threads and runs API](/api/rest/threads/) and [Agent and thread tools](/tools/reference/agents/).

## Content search

Both Find in Files and replace use the same HTTP API:

- `GET /api/orgs/:orgId/content/search` with query parameters `q` (required), optional `sourceId`, `dir`, `caseSensitive` (`true`/`false`), `wholeWord`, `regex`, `mask`, and `limit`.
- `POST /api/orgs/:orgId/content/replace` with the same matching fields plus `replacement`, optional `targets` for per-match replacement, and `dryRun`.

The server resolves the visible sources (all visible sources, or the one named `sourceId`), compiles the pattern once, and asks each source to search or replace with the remaining match budget. Responses include `fileCount`, `matchCount`, `files`, `truncated`, and `errors`; replace responses also include `dryRun`. If `q` is not a valid regular expression when regex mode is on, the request fails before searching. For API schemas and routes, see [Contracts package](/api/contracts/) and [REST reference](/api/rest/).

## Scope and filters

There is no global full-text search over chat messages in the desk UI. Search is split by surface:

| Surface | Searches | Scope and filters |
| --- | --- | --- |
| Find in Files | File contents across sources | All visible sources or one source, optional folder, file mask, case/word/regex, match limit. Replace uses the same scope and can be applied to one hit or all visible hits. |
| Semantic Search | Indexed knowledge chunks | All visible sources or one source, optional folder, limit 50 by default. |
| Thread header search | People messages and completed-run final answers in one thread | Full-text match over one thread; jump-to-message with scroll and highlight. |
| Sources explorer | File tree navigation | Section search field filters the Sources panel; source visibility and **Show hidden files** control what appears in the tree. |
| Threads sidebar | Thread titles and grouping labels | Section search field; filters by unit scope, thread kind (Agents, Groups, People, Issues, Experiments, Runs, Workflows), active/inactive view, display mode, and flat sort. |
| Inbox sidebar | Inbox item titles, body text, and fields; waiting/error thread titles and agent names | Section search field plus status (Unread/History), hidden sections, sort order, and archive view. |
| Other sidebar sections | The section's own rows (for example board names, dashboard names, feed names and descriptions, eval titles, workflow names) | Each section has its own search field stored separately in `harnesys.sidebar-section-search`. |
| Agent tools | Thread transcripts and knowledge | The `threads_search` tool performs keyword search over people messages and final answers of completed runs, scoped to the current thread or the whole project; tool outputs and the current run are not searchable. `threads_history` pages backward through older messages. See [Agent and thread tools](/tools/reference/agents/). |

Use [Knowledge search](/knowledge/search/) for semantic retrieval configuration and indexing behavior.
