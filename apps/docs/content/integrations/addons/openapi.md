---
title: "OpenAPI add-on"
order: 11
description: "Calling external HTTP APIs from agents through imported OpenAPI/Swagger specs: projects, auth credentials, per-agent operation grants, the api tool pack, response shaping and the usage skill."
---

## What it does

`harnesys.openapi` 1.2.0 (OpenAPI Gateway) is a lazy add-on with its own SQLite database (`migrations`, 16 MB quota) and no account connections. It lets an organization import OpenAPI 3.x or Swagger 2.0 JSON specifications as projects, store each project's base URL and credentials in the add-on's secret store, and grant individual operations to individual agents. Agents call only granted operations through the `api` tool pack, never fetching URLs directly and never seeing stored credentials.

Declared permissions: `http.fetch` with `{ "allowHttp": true }` (any host, plain HTTP and private network addresses allowed — the UI marks this insecure), `agents.read`, `files.read`, `files.locate`, `files.write`. The add-on has no config fields, triggers or jobs.

The add-on page view (`OpenAPI Gateway`) contains:

- **Projects** table from `GET /projects` (columns Project, Base URL, Security, Auth, Ops count, Spec sha, Updated). Header action **Add project** opens the import form (see below); row action **Edit** opens the edit form with footer actions **Test connection** and **Delete project** (with confirmation "Delete this project? Its operations, grants and stored token are removed.").
- **Operations** table from `GET /operations` with page size 100, client-side search, filters by Project (`/projects` options) and Agent (`/agents` options), and a **Granted to the selected agent** switch row action. The switch calls `/grants/toggle`; the table header master switch calls `/grants/set-all` for the filtered project/agent scope.

All add-on routes are organization routes declared with role `admin` except `GET /projects`, `GET /agents` and `GET /operations`, which are member routes. Admin routes reject callers without the `org.update` capability with `Admin role required for this route`.

## Importing specs

**Add project** asks for:

| Field | Required | Notes |
| --- | --- | --- |
| Name | yes | Unique project name (duplicate names rejected). Agents address the project by this name or by its UUID. |
| Base URL | no | Leave empty to use the first server URL from the spec (OpenAPI `servers[0].url` without template variables) or Swagger `schemes[0]://host + basePath`; `http://` is allowed for local/internal APIs (marked insecure). |
| Auth kind | yes | `none` (default), `bearer`, `basic`, `header`, `query`. |
| Header or query parameter name | for header/query | Required for `authKind` `header` or `query` (for example `X-Api-Key`). |
| Token or password | when auth non-none | Stored in the add-on secret store as `project.<safeId>.token`; never shown again. Required on create in practice (the import form accepts empty but later calls fail with `account_failed` "has no token set"). |
| User | basic only | Stored as `project.<safeId>.user`. |
| OpenAPI document (JSON file) | yes (create) | A `.json` file up to 4 MB (the UI file widget sets `maxKb: 4096`). Only JSON is accepted; pasting YAML fails with "spec is not valid JSON; paste the OpenAPI document as JSON". |

The spec parser accepts OpenAPI `openapi: "3.x.y"` or `swagger: "2.0"`. It walks `paths`, considers only `get`, `post`, `put`, `patch` and `delete` (with `head`/`options`/`trace` skipped with a warning), resolves local `$ref` pointers within the document, merges path-level and operation-level parameters, and extracts path/query/header parameters plus JSON (`application/json` or `*+json`) or `multipart/form-data` request bodies. A `body` parameter from Swagger 2.0 is treated as a JSON body. `operationId` is sanitized to `[a-zA-Z0-9_]`; missing IDs are synthesized as `<method>_<path slug>`, and duplicate IDs get `_2`, `_3`, … suffixes. The parser caps a document at 1000 operations and warns when truncated; unsupported request media types disable body input for that operation with a warning; no callable operations produces the warning "no callable operations found". Each operation's normalized spec (parameters, body presence/schema, up to 10 responses, truncated descriptions to 160 chars) is stored in SQLite; to keep rows bounded the stored spec is compacted to 24 KiB, first dropping schemas, then falling back to parameter names only.

Importing writes the project, replaces the operation set and reports counts in a toast: `Imported N operations (+added, +updated, removed)` plus warnings and a token note. On **Edit**, leaving a field empty keeps its current value; a new spec replaces operations in place (removed operation IDs also delete their grants), preserves grants for operation IDs that remain, and updates the spec sha. **Test connection** performs a `GET` to `baseUrl/` with the resolved auth and treats status `< 500` as reachable (`Reachable: HTTP <status> in <ms> ms`), otherwise reports the error (`project has no base URL`, missing token/user, network failure). Deleting a project removes its grants, operations, project row and the stored token/user secrets.

The routes backing this are `GET /projects`, `POST /projects/import`, `POST /projects/edit/:id`, `POST /projects/test/:id`, `POST /projects/delete/:id`, `GET /agents`, `GET /operations` (query `projectId`, `agentId`), `POST /grants/toggle` (query `agentId`, `projectId`, `operation`), and `POST /grants/set-all` (body `{ enabled }`; query `agentId`, optional `projectId`). Route validation errors are returned as HTTP 400 with `{ error }`.

## Auth

Auth kinds are injected by the add-on on every outgoing request:

| Auth kind | Injection |
| --- | --- |
| `none` | No auth |
| `bearer` | `Authorization: Bearer <token>` header |
| `basic` | `Authorization: Basic base64(<user>:<token>)` header; both user and token are required at call time or `account_failed` is returned naming the missing value |
| `header` | `<authParam>: <token>` header; `authParam` required at import/edit (default `X-Api-Key` in `buildAuth` but project validation requires the parameter) |
| `query` | `<authParam>=<token>` query parameter; like `header`, `authParam` is required at import/edit (call-time fallback `api_key`) |

Credentials are stored per project in the add-on secret store, not in the project row; `GET /projects` returns only the auth kind/label and a 12-character spec sha. `api_docs` includes an `auth` note describing what is injected and telling agents never to supply auth credentials themselves. `Test connection` uses the same injection path. Editing `token` (and `user` for basic) replaces the stored secrets and reports "Credentials updated."; deleting the project deletes them.

## Tools

The pack name is `api`; exposed tools are:

| Tool | Effect | Behavior |
| --- | --- | --- |
| `api_list` | read | Lists operations granted to the calling agent, with optional `project` filter and `limit` 1–200 default 50. Returns `{ projects, total, operations: [{project, operation, method, path, summary}] }`. Requires an agent call context (`agentId` in call meta); without it the tool returns `permission_denied` "api tools must be called from an agent session". |
| `api_docs` | read | Reads the detailed schema of granted operations: one `operation` or a batch `operations` array of up to 20. Returns parameters (name, location, required, schema), JSON body shape (or multipart instructions), documented responses and the auth note. Non-granted operations fail `permission_denied` listing some granted IDs. |
| `api_get` / `api_post` / `api_put` / `api_patch` / `api_delete` | read / write / write / write / destructive | Executes a granted operation by `project` (name or ID) and `operation`, with `params` (one flat object; path/query/header keys are routed by the stored spec), `body` (JSON for operations with a JSON body; for multipart, flat form fields), `files` (multipart only, up to one source per file: `path`, `content` or `contentBase64`, preferably an absolute host path the add-on reads via `files.read`), and optional response shaping (`fields`, `saveToFile`, `previewLimit`). The operation's HTTP status is returned as a normal result `{ status, contentType, responseHeaders, body }`; non-2xx statuses are not tool errors. `head`/`options`/`trace` operations are never imported. `api_get` is idempotent; `api_delete` is destructive; timeouts are 240 seconds for verb tools. |
| `api_grants_list` | read | Admin view of grants across agents and projects: filters `project`, `agent` (ID or exact name), `limit` default 100 max 500; returns agent, project, operation, method, path, summary and `grantedAt`. |
| `api_grants_grant` | destructive | Grants one agent (`agent` ID or name) access to a project's operation (`operation`) or `operations` array up to 100 in one approval card. Requires user approval; records one grant-audit row per operation and logs; returns per-entry `already` flags. |
| `api_grants_revoke` | destructive | Revokes one or up to 100 operations from an agent, with the same approval and audit behavior; returns `revoked` flags. |

Parameter validation rejects unknown parameter names (listing expected names/locations), missing required parameters (including path params that must be non-empty), missing required bodies, and a body on an operation without a JSON body type. `params` values are scalar-coerced (string/number/boolean stringified, objects JSON-stringified). A JSON string passed as `body` that parses cleanly is unwrapped as a pre-serialized body; a non-parsing string is sent as a JSON string. Multipart operations require `files` to carry `{ name, path | content | contentBase64 }` and form fields in `body` as a flat object; files on non-multipart operations are rejected. File paths are read through `ctx.files.read` in 4 MiB chunks.

Every verb tool also supports **batching** by passing `calls: [{ operation, params?, body?, files? }, …]` instead of `operation` (up to 20 entries, one approval for the whole batch). Entries run sequentially in order; failures do not stop later entries unless `stopOnError: true` (remaining entries are counted in `skipped`). Batch results are `{ project, total, done, skipped?, ok: [{ index, operation, …response }], failed: [{ index, operation, error }] }`. `params` are validated per call; `fields`, `saveToFile` and `previewLimit` apply to the whole batch.

Response shaping applies to the JSON body or raw text:

- `fields`: non-empty array of up to 32 unique keys; arrays of JSON objects are projected to those keys recursively (envelopes and non-object values are kept). If the response is not JSON the tool returns a note that fields were ignored.
- `saveToFile: true`: requires a thread session (`ctx.meta.threadId`); writes the full raw response body to `<thread dir>/tool-outputs/<operation-or-batch>-<timestamp>.json` in 2 MiB chunks and returns `{ savedTo, bytes, records?, recordsAt?, preview? }` instead of the body. The first array of objects found in the JSON body becomes `records`/`recordsAt` and its first `previewLimit` (default 3, max 10) records become `preview` (projected when `fields` is set). In batch mode all raw bodies are aggregated into one `-batch-` file as a JSON array of `{ index, operation, status, body }`, and each `ok` entry reports the shared `savedTo` with its own counters/preview. `saveToFile` with `previewLimit` only (no `saveToFile`) is rejected with `previewLimit only applies with saveToFile`. Inline bodies are capped at 256 KiB and truncated with a marker.

Tool inputs declare `project` (name or UUID), `operation` (operation ID from `api_docs`), `params`, `body`, `files`, `fields`, `saveToFile`, `previewLimit`, `calls`, `stopOnError`, and for grants listing/granting `agent`, `operations` etc. Agents are instructed through the pack skill to call `api_list` first, then `api_docs` before calls, to treat non-2xx statuses as data, and to never supply auth parameters.

## Usage skill and UI

The add-on contributes one content skill: id `usage`, title **API gateway usage**, kind `skill`, path `content/api-usage`. When the add-on is enabled it is installed into the organization skills directory as `addon-harnesys-openapi-usage`; the pack also embeds the skill for agents granted the `api` pack, where it documents the `api_*` flow, batching, response shaping, grants and error handling. There is no spec-to-skill generation feature in this add-on; the skill is static package content.

Administrators grant operations in the add-on page's **Operations** table: filter by project and agent, then toggle a row's **Granted to the selected agent** switch (or use the header master switch to grant/revoke all operations in the selected project scope for that agent). The `/grants/toggle` route revokes an existing grant or creates one; the `/grants/set-all` route grants all missing operations in scope or revokes the agent's grants in the selected project (or all projects when no project is selected). Agent-side self-service is available through the destructive `api_grants_grant` / `api_grants_revoke` / read-only `api_grants_list` tools, each grant/revoke surfaced as one user approval and written to the add-on's `grant_audit` table (`at`, `actor_agent_id`, `action`, `agent_id`, `project_id`, `operation_id`, `result`). The agent's Tools tab toggles the `api_*` pack tools themselves (tool allowlist and policy); it does not create operation grants. The per-operation grant in the add-on database is what `api_list`, `api_docs` and call dispatch enforce. Removing a grant does not delete the project's operations or credentials.
