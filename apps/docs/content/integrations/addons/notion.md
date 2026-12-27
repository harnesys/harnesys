---
title: "Notion add-on"
order: 10
description: "Using the Notion add-on: integration token setup, page and database tools, markdown conversion, limits and the bundled usage skill."
---

## Setup

`harnesys.notion` version 1.0.3 is a lazy, connectionless add-on. Its only declared permission is `http.fetch` scoped to `api.notion.com`; it has no worker, trigger, route, view or account connection. It makes Notion API requests (API version header `2022-06-28`) with a Notion internal integration token that is stored in the host vault.

1. In Notion create an internal integration at `https://www.notion.so/profile/integrations` and copy its secret (starts with `ntn_`).
2. In the organization **Settings → Agent setup → Add-ons → Marketplace**, enable **Notion** (no required permissions beyond `http.fetch`).
3. On the Notion add-on page → **Configuration**, paste the token into the **Notion integration token** secret field and save. The help text notes that the integration must then be shared with each target page or database in Notion (page menu → Connections). Config reads the secret via `ctx.secrets.get('token')`; until a token is set, every tool returns `account_failed` with account code `not_configured` and the detail "no Notion integration token configured; set the Notion integration token in the add-on config on the add-on card".
4. Grant the **notion** tool pack to the agents that should use it. Because the add-on has no connection, there is no account binding step.

Notion API errors are mapped by status: 400 → `invalid_params` with the Notion message, 401/403 → `account_failed` (`unauthorized`), 404 → `not_found`, 409 → `conflict`, 429 → retryable `rate_limited`, 5xx → retryable `unavailable`, other statuses → `internal`. Because Notion exposes only objects shared with the integration, pages not shared are absent from search results rather than erroring.

## Knowledge: pages, databases and markdown

The add-on does not mount Notion as a knowledge source; agents read and write Notion content through tools. The tool pack name is `notion`, so exposed tool names are `notion_<tool>`. Page bodies are converted between Notion blocks and markdown:

- Markdown to blocks supports `#`/`##`/`###` headings, paragraphs, `- ` / `*` bullet items, `1.` numbered items, `- [ ]` / `- [x]` to-dos, `> ` quotes, fenced code blocks with language (unknown languages fall back to `plain text`), `---` dividers, and callouts. Indented list lines become nested children.
- Blocks to markdown renders headings, bulleted/numbered lists, to-dos as `- [ ]`/`- [x]`, quotes, code fences, dividers, callouts (with an emoji prefix), and indents nested blocks by depth. Unsupported or child-page/child-database blocks render as `*(type)*`. Rich-text items are flattened to their plain text content.

Reading tools:

| Tool | Behavior |
| --- | --- |
| `notion_search` | Searches pages and databases shared with the integration. Inputs: `query` (empty lists everything shared; matches titles and content), optional `objectType` (`page` or `database`), `pageSize` 1–100 default 20, `startCursor`. Returns `results` with id, type, title, url, `hasMore` and `nextCursor`. |
| `notion_get_page` | Reads page metadata by `pageId`: title, url, icon, parent and every property flattened to text. Does not read the body. |
| `notion_get_page_content` | Reads a page body as markdown by `pageId`; optional `maxDepth` 1–5 default 3; fetches children in pages of 100 and sets `truncated: true` when markdown length reaches 200,000 characters. |
| `notion_get_database` | Reads a database schema by `databaseId`: title, url, description and every property with name, type and option names for select, multi-select and status. Call before querying or creating a page to see accepted properties. |
| `notion_query_database` | Queries a database by `databaseId` with optional raw Notion `filter` object, raw `sorts` array, `pageSize` 1–100 default 20, `startCursor`. Returns rows with pageId, title, url and properties as plain text; includes `hasMore`/`nextCursor`. Rows do not include page bodies; use `notion_get_page_content` with the row `pageId` for content. |

Writing tools:

| Tool | Effect | Behavior |
| --- | --- | --- |
| `notion_create_page` | write | Requires `parentType` (`database_id` or `page_id`), `parentId`, optional `title`, `content` markdown, `icon` emoji, `properties` (simple values: strings, numbers, booleans, select names) and `rawProperties` (raw Notion property objects for advanced types). For a database parent, the database schema is read to resolve the title column and coerce simple values to select/status/multi-select; `content` becomes child blocks under the new page. Returns pageId, url and title. |
| `notion_update_page` | write | By `pageId`: optional `title` (resolves the page's title property), `properties`/`rawProperties`, `icon` emoji, or `archived` boolean to trash/restore. Does not change the page body. |
| `notion_append_blocks` | write | Appends `content` markdown converted to blocks at the end of the page body by `pageId`; rejects content that produces no blocks; returns the number of appended blocks. |
| `notion_update_block` | write | Rewrites one block by `blockId`. Accepted block types: paragraph, heading_1/2/3, bulleted_list_item, numbered_list_item, to_do, quote, code, callout. Optional `content` replaces the text (plain text, no markdown parsing), `checked` toggles a to-do, `language` changes code syntax (mapped through the same language list). The block type is read from Notion first; unsupported types are refused with `unsupported` and the reason. |
| `notion_delete_block` | destructive | Deletes one block and its children by `blockId`; Notion moves it to the trash where it can be restored. |

Property values on read are flattened to plain text; advanced types (relations, rollups, formulas) return the raw type name as documented by the manifest. Write advanced types through `rawProperties`; a property value's text can be coerced to a database column of type select/status/multi-select when the schema expects it.

## Tools

The 10 tools above are the complete pack: `notion_search`, `notion_get_page`, `notion_get_page_content`, `notion_create_page`, `notion_update_page`, `notion_append_blocks`, `notion_update_block`, `notion_delete_block`, `notion_query_database`, `notion_get_database`. Read tools declare `effect: "read"` and are idempotent except write tools; `notion_delete_block` is `destructive`. Input validation rejects missing/empty required strings, integer parameters outside their min/max ranges (`optionalInt`), invalid enum values and non-object `properties`/`rawProperties` with `invalid_params`. Tool calls run against the Notion API; there is no pagination helper beyond the returned `nextCursor`.

## Skills

The add-on contributes one content skill, id `howto`, title **Working with Notion**, kind `skill`, path `content/howto`. When the add-on is enabled the skill is installed into the organization skills directory as `addon-harnesys-notion-howto` (its `SKILL.md` frontmatter is parsed by the host; the pack also embeds the skill for agents granted the `notion` pack so the agent receives the usage instructions with the pack). The skill files are read from the package's `content/howto` directory; they are not editable from the add-on page. The add-on has no custom UI view, no configuration beyond the token, and no triggers, jobs or migrations. All data stays on Notion's side; the add-on database is not used.
