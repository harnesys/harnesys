---
title: "Workspace, files, and IDE API"
order: 14
description: "REST endpoints for sources, worktrees, Git operations, content files, terminals, organization Git settings, LSP, previews, and workspace setup."
---

# Workspace, files, and IDE API

Paths are relative to the API base (`/api` by default). Session authentication (`Authorization: Bearer <token>`) is required; organization routes take `/orgs/:orgId` and reject a conflicting `X-Org-Id` header. Many source/content routes accept `X-Surface-Host-Id` to resolve host-local data. Preview, workflow, run, human-task, and workflow-artifact controllers add `OrgAccessGuard`; workflow reads also use `DeskReadGuard` (`desk.read`) and writes use `DeskWriteGuard` (`desk.write`). Source/content/LSP/terminal controllers do not attach an organization guard on the controller; specific use cases check `source.write` (SSH attach), `source.read`/`source.write` (host directory browser), `terminal.open` (terminal creation), and node callers attaching a folder must satisfy the `source.materialize` node action.

Several source routes are local-ops ticket-eligible in the session guard (`X-Harnesys-Ticket` header or `?ticket=` query): `POST /orgs/:orgId/sources`, `POST /orgs/:orgId/sources/:sourceId/prepare`, `GET /orgs/:orgId/sources/destination-default`, `POST /orgs/:orgId/sources/:sourceId/relocate`, `POST /orgs/:orgId/sources/:sourceId/worktrees/preview`, `POST /orgs/:orgId/sources/:sourceId/worktrees/:worktreeId/switch`, `DELETE /orgs/:orgId/sources/:sourceId`, `POST /orgs/:orgId/workspace/ensure`, `POST /orgs/:orgId/browse-dirs`, and `GET`/`PATCH /orgs/:orgId/backup/sources` (the backup routes also attach `OrgAccessGuard` + `OrgUpdateGuard`, which still require a session principal). The Git credential helper route accepts `?key=` as a local-ops credential. See [Authentication](/api/auth/).

## Sources

A `Source` has `id`, `orgId`, `name`, `description`, `distribution`, `uiVisibility` (`org`/`host`), `isDefault`, `vcs` (`SourceVcs | null`), `availability: { hostIds }`, `path`, `pathKind` (`local`/`remote`), capability flags (`capabilities`), and timestamps. Distributions:

- `host-bound`: `{ kind: "host-bound", hostId }` (local folder on a host)
- `addon-cloud`: `{ kind: "addon-cloud", addonId, sourceKindId, accountId?, remoteFolderId }` (attached through an add-on source kind)
- `ssh`: `{ kind: "ssh", connectionId, remotePath }` (absolute POSIX path without `..`)

| Method | Path | Access | Key inputs | Response |
| --- | --- | --- | --- | --- |
| GET | `/orgs/:orgId/sources` | Session | Optional `X-Surface-Host-Id` | `{ sources: Source[] }` |
| POST | `/orgs/:orgId/sources` | Session (node bearer callers must satisfy `source.materialize`); ticket (`source.write`) | Host-bound folder attach: `absolutePath`, optional `name`, `hostId`, `uiVisibility`, `operationId` | `201` `Source` (ticket requests are pinned to the ticket node) |
| POST | `/orgs/:orgId/sources/git` | Session | Either `url` or `accountId` + `repo` (`owner/name`), never both; optional `name`, `hostId`, `uiVisibility`, `branch`, `credRef` (not with `accountId`), `destinationPath`, `operationId` | `201` `Source` |
| POST | `/orgs/:orgId/sources/attach-ssh` | `source.write` (use case) | `connectionId` (uuid), `remotePath` (absolute POSIX, no `..`), optional `name`, `uiVisibility` | `201` `Source` |
| GET | `/orgs/:orgId/sources/destination-default` | Session; ticket eligible | Query `hostId`, `name` | `{ path }` |
| GET | `/orgs/:orgId/sources/:sourceId` | Session | Optional `X-Surface-Host-Id` | `Source` |
| GET | `/orgs/:orgId/sources/:sourceId/host-status` | Session | Optional `X-Surface-Host-Id` | `{ statuses: SourceHostStatus[] }` (`hostId`, `nodeStatus`, `materialization`: `absent`/`materializing`/`ready`/`failed`, `lastConfirmedAt`, `errorCode`, `stale`, `path`, `defaultWorktreeId?`, `lastConflictPaths`, `refreshRequired`, `availabilityReason?`) |
| GET | `/orgs/:orgId/sources/:sourceId/location` | Session | Query `hostId?` | `{ path, pathKind, state, primaryWorktreeId }` |
| POST | `/orgs/:orgId/sources/:sourceId/prepare` | Session or ticket; for addon-cloud sources calls prepare-cloud | `hostId` (uuid), optional `destinationPath`, `operationId` | `{ sourceId, hostId, operationId, state, worktreeId, path }` |
| POST | `/orgs/:orgId/sources/:sourceId/relocate` | Session or ticket | `{ mode: "move" \| "adopt", destinationPath, hostId }` | Relocate result |
| POST | `/orgs/:orgId/sources/:sourceId/git/refresh` | Session | `{ hostId, worktreeId? }` | `Source` |
| GET | `/orgs/:orgId/sources/:sourceId/git/branches` | Session | Query `hostId` (uuid) | `ListGitBranchesResult` |
| POST | `/orgs/:orgId/sources/:sourceId/git/branch/delete` | Session | `{ hostId, branch (≤200) }` | `Source` |
| PATCH | `/orgs/:orgId/sources/:sourceId` | Session | `{ name }` | `Source` |
| PATCH | `/orgs/:orgId/sources/:sourceId/visibility` | Session | `{ uiVisibility }` | `Source` |
| PATCH | `/orgs/:orgId/sources/:sourceId/default` | Session | Optional `X-Surface-Host-Id` | `Source` marked default |
| DELETE | `/orgs/:orgId/sources/:sourceId` | Session or ticket | Optional body `{ deleteFiles?, confirmedPaths? }` | `204` |

### Source VCS, worktrees, and credential helper

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| POST | `/orgs/:orgId/sources/:sourceId/git/init` | `{ hostId }` | `{ ok: true }` |
| POST | `/orgs/:orgId/sources/:sourceId/git-remote` | `{ url, credRef?, hostId }` | `Source` |
| PATCH | `/orgs/:orgId/sources/:sourceId/availability` | `{ hostIds: uuid[] }` | `Source` |
| POST | `/orgs/:orgId/sources/:sourceId/refresh-vcs` | — | `{ vcs: SourceVcs \| null }` |
| GET | `/orgs/:orgId/sources/:sourceId/worktrees` | — | `{ worktrees: RepositoryWorktree[] }` (`id`, `hostId`, `branch`, `path`, `isPrimary`, `baseCommit`, `state`: `creating`/`ready`/`failed`/`removing`, `activeRunId`, `operationId`, `issueId`, `lastErrorCode`, `dirty`, `unpushed`, timestamps) |
| POST | `/orgs/:orgId/sources/:sourceId/worktrees` | `hostId`, `operationId` (uuid), `branch`, optional `createBranch`, `from` | `RepositoryWorktree` |
| POST | `/orgs/:orgId/sources/:sourceId/worktrees/preview` | `{ hostId, branch }` | `{ path }` |
| POST | `/orgs/:orgId/sources/:sourceId/worktrees/:worktreeId/switch` | `{ branch, createFrom?, track?, detach?, releaseIssue? }` | `{ branch, head, path }` |
| DELETE | `/orgs/:orgId/sources/:sourceId/worktrees/:worktreeId` | — | `{ worktreeId, operationId, result: "removed" \| "failed", errorCode? }`; error codes `WORKTREE_NOT_CLEAN`, `BRANCH_IN_USE`, `SOURCE_NOT_READY` |
| GET | `/orgs/:orgId/sources/:sourceId/git-credential` | Query `key` (required) | `200` plain-text token only when `key` exactly matches the source's stored credential key; otherwise `404`. The controller has no session auth; the session guard accepts the local-ops `key` query credential for this route (see comment in source: Git invokes it through the configured credential helper) |

## Git operations

All source Git routes are under `/orgs/:orgId/sources/:sourceId/git`. Read queries require `hostId` and `worktreeId` (plus `path` for diff, `limit` for log, `sha` for show). Write bodies require `hostId` and `worktreeId`. Responses are typed in `@harnesys/studio-shared` Git types.

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| GET | `.../git/status` | `hostId`, `worktreeId` | `GitStatusResponse` (branch, sync state, file counts/changes, local/recent/remote refs and tags with upstream tracking) |
| GET | `.../git/file-status` | `hostId`, `worktreeId` | `GitFileStatusResponse` (staged/unstaged/untracked file lists) |
| GET | `.../git/diff` | `hostId`, `worktreeId`, `path` | `GitDiffResponse` |
| GET | `.../git/log` | `hostId`, `worktreeId`, `limit?` | `GetGitLogResult` |
| GET | `.../git/show` | `hostId`, `worktreeId`, `sha` | `GitCommitDetail` |
| GET | `.../git/head-message` | `hostId`, `worktreeId` | `GitHeadCommit \| null` |
| POST | `.../git/add` | `hostId`, `worktreeId`, `paths?` | `{ ok: true }` |
| POST | `.../git/unstage` | `hostId`, `worktreeId`, `paths` (default `[]`) | `{ ok: true }` |
| POST | `.../git/discard` | `hostId`, `worktreeId`, `paths` (≥1), `untrackedPaths` (default `[]`) | `{ ok: true }` |
| POST | `.../git/commit` | `hostId`, `worktreeId`, `message`, optional `paths`, `amend` | `{ ok: true }` |
| POST | `.../git/revert` | `hostId`, `worktreeId`, `sha` | `{ ok: true }` |
| POST | `.../git/generate-message` | `hostId`, `worktreeId`, `paths` (≥1) | SSE stream: `commit-message.delta` (`{ text }`), `commit-message.done`, or `error` |
| POST | `.../git/push` | `hostId`, `worktreeId`, optional `ref`, `tag` | `{ ok: true }` (pushes the current branch, or the named branch/tag when `ref` is set) |
| POST | `.../git/pull` | `hostId`, `worktreeId` | `{ ok: true }` |
| POST | `.../git/fetch` | `hostId`, `worktreeId` | `{ ok: true }` |
| POST | `.../git/merge` | `hostId`, `worktreeId`, `branch` | `{ ok: true }` |
| POST | `.../git/branches` | `hostId`, `worktreeId`, `name`, optional `from` | `CreateGitBranchResult` |
| POST | `.../git/branch/rename` | `hostId`, `worktreeId`, `oldName`, `newName` | `{ ok: true }` |
| POST | `.../git/branch/update` | `hostId`, `worktreeId`, `branch` | `{ ok: true }` (fast-forwards a non-current local branch from its upstream) |
| POST | `.../git/rebase` | `hostId`, `worktreeId`, `onto` | `{ ok: true }` |
| GET | `.../git/compare` | `hostId`, `worktreeId`, `ref`, optional `against` | `GitCompareResponse` (diff against `against` or the working tree) |
| POST | `.../git/tag/delete` | `hostId`, `worktreeId`, `tag` | `{ ok: true }` |
| POST | `.../git/remote-branch/delete` | `hostId`, `worktreeId`, `remote`, `branch` | `{ ok: true }` |
| POST | `.../git/init` | `hostId` | `{ ok: true }` |

## Organization Git settings

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| GET | `/orgs/:orgId/git/summary` | — | `GitSourceSummary[]` per source |
| GET | `/orgs/:orgId/git/file-status` | — | `GitOrgFileStatus[]` |
| GET | `/orgs/:orgId/git/machine` | — | `GitMachineInfo` (machine Git identity) |
| PUT | `/orgs/:orgId/git/machine` | `GitIdentityBody` (name/email/identity fields validated by schema) | `GitMachineInfo` |

## Content (files on a source)

Content routes are under `/orgs/:orgId/sources/:sourceId/content` and operate on a source root or a `worktreeId`. `ContentPathQuery`: `path` (default `""`), `worktreeId?`, `includeIgnored?` (`true`/`false`), `depth?` (positive integer). Limits: editor write 2 MB, download 100 MB, tree entries 20,000.

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| GET | `.../content/tree` | Query `path?`, `worktreeId?`, `includeIgnored?`, `depth?` | `{ path, entries: ContentEntry[], truncated? }`; entries have `name`, `path`, `type` (`file`/`dir`), optional `size`, `mtime`, `ignored` |
| GET | `.../content/read` | Query `path`, `worktreeId?` | JSON `{ path, etag, size, encoding: "utf-8" \| "base64", content }` with `ETag` response header |
| PUT | `.../content/write` | Query `path`, `worktreeId?`; body `{ content, encoding? }` (default `utf-8`); optional `If-Match` header | `{ path, etag }` |
| POST | `.../content/mkdir` | `{ path, worktreeId? }` | `204` |
| DELETE | `.../content/remove` | Query `path`, `worktreeId?` | `204` |
| POST | `.../content/move` | `{ items: [{ from, to }] (1–500), worktreeId?, overwrite? }`; `overwrite: true` replaces existing destinations and restores them if the batch fails | `{ moved: [{ from, to }] }` |
| POST | `.../content/copy` | Same shape as move | `{ copied: [{ from, to }] }` |
| POST | `.../content/import` | `{ items: [{ fromAbs, toRel }] (1–500), worktreeId? }` | `{ imported: [{ fromAbs, toRel }] }` |
| GET | `.../content/stat` | Query `path`, `worktreeId?` | `{ path, type, size, mtime, etag }` |
| POST | `.../content/duplicate` | `{ path, worktreeId? }` | `{ path }` of the duplicate |
| POST | `.../content/reveal` | `{ path, worktreeId? }` | `204` |
| GET | `.../content/download` | Query `path`, `worktreeId?` | Attachment bytes (`application/zip` for `.zip` names, otherwise `application/octet-stream`) |

Cross-source text search and replace (`GET /orgs/:orgId/content/search`, `POST /orgs/:orgId/content/replace`) is documented in [Knowledge API](/api/rest/knowledge/#content-search-and-replace). Files and editor behavior are described in [Files](/workspace/files/) and [Editor](/workspace/editor/).

## Terminals

Terminal sessions are listed and managed per source or per host connection. Session records are `TerminalSessionRecord`; creation requires `terminal.open`; listing/rename/archive/stop/delete do not check a capability in the controller.

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| GET | `/orgs/:orgId/sources/:sourceId/terminals` | Query `includeArchived?` (`true`/`false`) | `TerminalSessionRecord[]` |
| POST | `/orgs/:orgId/sources/:sourceId/terminals` | `{ cwd? }` | `TerminalSessionRecord` |
| PATCH | `/orgs/:orgId/sources/:sourceId/terminals/:sessionId` | `{ title }` (1–80) | `TerminalSessionRecord` |
| PATCH | `/orgs/:orgId/sources/:sourceId/terminals/:sessionId/archive` | — | `TerminalSessionRecord` |
| PATCH | `/orgs/:orgId/sources/:sourceId/terminals/:sessionId/unarchive` | — | `TerminalSessionRecord` |
| POST | `/orgs/:orgId/sources/:sourceId/terminals/:sessionId/stop` | — | `204` |
| DELETE | `/orgs/:orgId/sources/:sourceId/terminals/:sessionId` | — | `204` |
| GET | `/orgs/:orgId/terminals` | Query `includeArchived?` | `TerminalSessionRecord[]` for the org (including host terminals) |
| POST | `/orgs/:orgId/terminals` | `{ connectionId (uuid), cwd?, purpose?: "logs" }` | `TerminalSessionRecord` |
| PATCH | `/orgs/:orgId/terminals/:sessionId` | `{ title }` | `TerminalSessionRecord` |
| PATCH | `/orgs/:orgId/terminals/:sessionId/archive` | — | `TerminalSessionRecord` |
| PATCH | `/orgs/:orgId/terminals/:sessionId/unarchive` | — | `TerminalSessionRecord` |
| POST | `/orgs/:orgId/terminals/:sessionId/stop` | — | `204` |
| DELETE | `/orgs/:orgId/terminals/:sessionId` | — | `204` |

The terminal WebSocket protocol is covered in [Realtime API](/api/realtime/) and [Terminal](/workspace/terminal/).

## Workspace setup

`POST /orgs/:orgId/workspace/ensure` (session or local-ops ticket) returns `{ ensured: boolean }` after ensuring the org workspace exists. See [Projects](/workspace/projects/).

## LSP

LSP routes are mounted at `/orgs/:orgId/lsp` and `/orgs/:orgId/sources/:sourceId/lsp` without an extra controller guard. `OrgLspListResponse` contains `servers[]` (`serverId`, `origin`, `role`: `intelligence`/`lint`, `command`, `args?`, `extensionToLanguage`, `disabled`, `granted`, `binaryOk`, `status`: `live`/`off`/`error`, `lastError?`), `diagnostics[]`, `runtime` (`idleTimeoutMinutes` 0–240, `maxSessions` 1–32), optional `catalog[]` (`serverId`, label, description, role, command, args, extensionToLanguage, install command, `installable`, `installed`, `binaryOk`), and optional `raw`.

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| GET | `/orgs/:orgId/lsp` | — | `OrgLspListResponse` |
| PUT | `/orgs/:orgId/lsp` | Raw unvalidated body (stored/merged by use case) | `OrgLspListResponse` |
| PUT | `/orgs/:orgId/lsp/runtime` | `{ idleTimeoutMinutes, maxSessions }` | `OrgLspListResponse` |
| PUT | `/orgs/:orgId/lsp/servers/:serverId` | `{ command, args?, extensionToLanguage?, role? }` | `OrgLspListResponse` |
| DELETE | `/orgs/:orgId/lsp/servers/:serverId` | — | `204` |
| POST | `/orgs/:orgId/lsp/servers/:serverId/install-binary` | — | `OrgLspListResponse` |
| POST | `/orgs/:orgId/lsp/:serverId/restart` | — | `OrgLspListResponse` |
| POST | `/orgs/:orgId/lsp/:serverId/stop` | — | `OrgLspListResponse` (`disabled: true`) |
| POST | `/orgs/:orgId/lsp/:serverId/enable` | — | `OrgLspListResponse` (`disabled: false`) |
| GET | `/orgs/:orgId/sources/:sourceId/lsp` | — | `OrgLspListResponse` scoped to the source |
| PUT | `/orgs/:orgId/sources/:sourceId/lsp` | Raw body | `OrgLspListResponse` |
| POST | `/orgs/:orgId/lsp/documents` | `LspDocumentSyncBody` schema (`worktreeId` optional) | `202` sync result |
| POST | `/orgs/:orgId/lsp/diagnostics` | `LspQueryBody` schema (`worktreeId` optional) | Diagnostics result |
| POST | `/orgs/:orgId/lsp/hover` | `LspQueryBody` | Hover result |
| POST | `/orgs/:orgId/lsp/definition` | `LspQueryBody` | Definition result |
| POST | `/orgs/:orgId/lsp/references` | `LspQueryBody` | References result |
| POST | `/orgs/:orgId/lsp/completion` | `LspCompletionQueryBody` | Completion list |
| POST | `/orgs/:orgId/lsp/completion-resolve` | `LspCompletionResolveQueryBody` | Resolved completion item |
| GET | `/orgs/:orgId/lsp/events` | Query `sourceId`, optional `worktreeId` | SSE stream (`data: <json>`) of diagnostics frames whose working directory matches the source or worktree root, with keep-alives |

Language server configuration is described in [Languages](/workspace/languages/).

## Previews

`PreviewController` uses `OrgAccessGuard` and returns `Cache-Control: no-store` JSON (except the streamed creation errors propagate as exceptions). A `PreviewSessionView` has `id`, `kind` (`static`/`proxy`/`external`), `name`, `url`, `externalUrl`, `sourceId`, `path`, `worktreeId`, `port`, `createdAt`, `expiresAt`.

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| GET | `/orgs/:orgId/previews` | `Host`/origin taken from request | `{ sessions: PreviewSessionView[] }` |
| GET | `/orgs/:orgId/previews/ports` | — | `{ ports: [{ port, pid, command }] }` listening ports (1–65535) |
| POST | `/orgs/:orgId/previews/static` | `{ sourceId, path, worktreeId? }` | `201` `PreviewSessionView` |
| POST | `/orgs/:orgId/previews/proxy` | `{ port }` (1–65535) | `201` `PreviewSessionView` |
| POST | `/orgs/:orgId/previews/external` | `{ url }` | `201` `PreviewSessionView` |
| DELETE | `/orgs/:orgId/previews/:id` | — | `{ ok: true }` |

See [Previews](/workspace/previews/) and [Realtime API](/api/realtime/) for preview proxying.

## Workflows

Workflow definitions, templates, runs, human tasks, and workflow artifacts are served under `/api/orgs/:orgId/workflows`, `/workflow-runs`, `/workflow-human-tasks`, and `/workflow-artifacts`, guarded by `OrgAccessGuard` + `DeskReadGuard` (mutating routes add `DeskWriteGuard`). Their endpoint tables, request/response shapes, SSE stream framing, summary flow, and confirmation errors are documented in [Automations API](/api/rest/automations/#workflows). Workflow concepts, node specs, and UI usage are in [Workflows](/workspace/workflows/) and [Workflow nodes](/agents/graph/nodes/); dashboards are under [Observability API](/api/rest/observability/).

## Errors

| Case | Status / code | Notes |
| --- | --- | --- |
| Missing source/add-on/session | `401`/`404` | Unknown source, worktree, preview, workflow, run, or artifact |
| Invalid path or payload | `400` validation | Absolute remote paths without `..`, non-empty path, body limits, duplicate/invalid UUIDs |
| Conflict on file save/copy | `409` | `ContentConflictException` on `If-Match` ETag mismatch; `ContentAlreadyExistsException` when a destination exists |
| Worktree delete failure | `200` with `result: "failed"` | `errorCode` is one of `WORKTREE_NOT_CLEAN`, `BRANCH_IN_USE`, `SOURCE_NOT_READY` |
| Workflow start without confirmation | `400`/policy error | `confirmation_required` or `policy_denied` |
| SSE failure or resync | `error` event or `resync` frame | Workflow run stream sends `resync` when event sequence gap/backlog conditions occur |
