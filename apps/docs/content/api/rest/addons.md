---
title: "Add-ons, plugins, apps, MCP API"
order: 12
description: "REST endpoints for add-on packages and per-organization add-ons, jobs, triggers, sources, diagnostics, routes, plugins, app definitions, MCP servers, and browser configuration."
---

# Add-ons, plugins, apps, and MCP API

Paths are relative to the API base (`/api` by default). Every route requires a session (`Authorization: Bearer <token>`) unless marked **Public**; public add-on and app callback routes are documented in [Integration routes and callbacks](/api/rest/integrations/). Org-scoped paths carry `/orgs/:orgId/...`; for those that use `OrgAccessGuard`, the caller must be a member of the path organization and a conflicting `X-Org-Id` header fails with `403`. Mutating add-on actions also require `AddonOrgAdminGuard` (`org.update`, i.e. owner/admin), and host-wide package administration requires `AddonHostAdminGuard` (`host.promote`, held by owner). Add-on domain errors use the standard exception envelope `{ statusCode, errorCode, message, path, timestamp, traceId?, details? }` with codes such as `not_found`, `permission_denied`, `invalid_params`, `rate_limited`, `incompatible`, `needs_consent`, `in_use`, `manifest_invalid`, `quarantined`, and `migration_failed`. Custom add-on route results (`/orgs/:orgId/addons/:addonId/r/*`) are add-on-owned responses: their status and body pass through unchanged (including Webhook add-on bodies such as `{ "error": "invalid_signature" }`); host-generated add-on errors use the standard envelope.

## Host add-on packages

`AddonsPackagesController` is mounted at `/addons` and guarded at class level by `AddonHostAdminGuard`. Packages are installed on the host; organizations later enable them individually.

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| GET | `/addons/packages` | — | `{ items: AddonPackageView[] }` with `id`, `version`, `digest`, `source`, `trust` (`builtin`/`local`/`external`), title/description/branding, manifest summary (`platform`, `activation` lazy/resident, `runtimeProfile` trusted/restricted, homepage?, license?, features[]), `warnings[]` |
| POST | `/addons/packages/plan` | `{ source }` | `InstallPlan` (`planId`, `id`, `version`, `digest`, `source`, `trust`, title/description, `permissions[]` with risk/scope/reason/optional/baseline/granted, `connections[]`, `warnings[]`) |
| POST | `/addons/packages/upload` | Multipart form with `file` (`.zip` archive) | `InstallPlan` (`400` when `file` is missing) |
| POST | `/addons/packages/plan/:planId/confirm` | — | `InstallPlan` for the confirmed install |
| POST | `/addons/packages/rescan` | — | `AddonRescanResult` (`{ added: [{ id, version }] }`) |
| DELETE | `/addons/packages/:id/:version` | — | Deletes that installed package version (empty response) |
| POST | `/addons/packages/prune` | — | `PruneResult` |
| GET | `/addons/policy` | — | `AddonPolicyView` (`forbiddenPermissions[]`, `forbiddenHosts[]`, `allowedSources[]`, `allowUnsandboxedExternal` default `false`) |
| PUT | `/addons/policy` | Partial policy fields | Updated `AddonPolicyView` |

## Organization add-ons

`AddonsOrgController` uses `OrgAccessGuard`; every mutating route also uses `AddonOrgAdminGuard`. `GET /orgs/:orgId/addons/:id` works for installed add-ons and for host-installed packages not yet enabled (`installed: false`, `enabled: false`, `health: "stopped"`); the special platform trigger owner id is also addressable.

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| GET | `/orgs/:orgId/addons` | — | `{ items: OrgAddonSummary[] }` (`orgId`, `addonId`, `version`, title/description/branding, `enabled`, `installed`, `health`: `stopped`/`running`/`failed`/`quarantined`, `lastError`, `compatibility` outcome/reasons/skipped, `updateAvailable`, `warnings[]`) |
| GET | `/orgs/:orgId/addons/:id` | — | `OrgAddonDetail`: summary fields plus `manifest`, `notes`, `contributions[]`, normalized `capabilities[]`, `permissions` (`declared`, `granted`, `diff` added/removed), `connections[]` (account bindings, `needsSetup`), `configValues` |
| POST | `/orgs/:orgId/addons/:id/enable` | `{ version?, grants: [{ id, scope? }] }` (grants default `[]`) | `OrgAddonRow` (`orgId`, `addonId`, `version`, `enabled`, `grantsJson`, `grantsDigest`, `configJson`, `health`, `lastError`, timestamps); incompatible packages fail `409` |
| POST | `/orgs/:orgId/addons/:id/disable` | — | Empty response; instance stopped |
| POST | `/orgs/:orgId/addons/:id/update` | `{ version, grants? }` | `OrgAddonRow` (moving to a version that expands permissions fails with `409 needs_consent` unless grants are supplied) |
| POST | `/orgs/:orgId/addons/:id/rollback` | `{ version }` | `OrgAddonRow` |
| PUT | `/orgs/:orgId/addons/:id/grants` | `{ grants: [{ id, scope? }] }` | `OrgAddonRow` |
| PUT | `/orgs/:orgId/addons/:id/config` | `{ values: Record<string, unknown>, secrets?: Record<string, string \| null> }` | `OrgAddonRow`; `null` secret clears it |
| PUT | `/orgs/:orgId/addons/:id/bindings/:connectionId` | `{ accountIds: string[] }` | `OrgAddonRow` |
| POST | `/orgs/:orgId/addons/:id/restart` | — | Supervisor restart snapshot |
| POST | `/orgs/:orgId/addons/:id/quarantine/reset` | — | Supervisor restart with reason `quarantine_reset` |
| DELETE | `/orgs/:orgId/addons/:id` | Query `data=keep` (default) or `purge` | Empty response; uninstalls from the org |

### Add-on jobs

| Method | Path | Access | Response |
| --- | --- | --- | --- |
| GET | `/orgs/:orgId/addons/:addonId/jobs` | `OrgAccessGuard` | `{ items: AddonJobView[] }` for jobs contributed in the add-on registry: `addonId`, `jobId`, `title`, `schedule` (`{ cron }` or `{ everySec }`), optional `timezone` (`org`/`utc`), `enabled`, `nextRunAt`, `lastRunAt`, `lastStatus` |
| PATCH | `/orgs/:orgId/addons/:addonId/jobs/:jobId` | `AddonOrgAdminGuard` | Empty response; body `{ enabled: boolean }` |
| POST | `/orgs/:orgId/addons/:addonId/jobs/:jobId/run` | `AddonOrgAdminGuard` | `{ status: string \| null }` |

All job routes verify that the add-on is installed in the organization (`404 not_found` otherwise).

### Add-on triggers

Managed trigger instances for an add-on (or the platform trigger owner). List returns `TriggerInstanceView` objects: `instanceId`, `addonId`, `triggerId`, `label`, `config`, `instructions`, `target?`, `status` (`active`/`paused`/`archived`), `once`, `archivedAt`, `warnings[]`, timestamps.

| Method | Path | Access | Key inputs | Response |
| --- | --- | --- | --- | --- |
| GET | `/orgs/:orgId/addons/:addonId/triggers` | `OrgAccessGuard` | Query `archived=1\|true` to include archived | `{ items: TriggerInstanceView[] }` |
| POST | `/orgs/:orgId/addons/:addonId/triggers` | `AddonOrgAdminGuard` | `triggerId`, `label`, `config?`, `instructions?`, `target?`, `enabled?` (default true), `once?` (default false) | `201` `TriggerInstanceView` |
| PATCH | `/orgs/:orgId/addons/:addonId/triggers/:tid` | `AddonOrgAdminGuard` | Any of `label`, `config`, `instructions`, `target`, `enabled`, `once` | `TriggerInstanceView` |
| DELETE | `/orgs/:orgId/addons/:addonId/triggers/:tid` | `AddonOrgAdminGuard` | — | Empty response |
| POST | `/orgs/:orgId/addons/:addonId/triggers/:tid/archive` | `AddonOrgAdminGuard` | — | Empty response |
| POST | `/orgs/:orgId/addons/:addonId/triggers/:tid/restore` | `AddonOrgAdminGuard` | — | Empty response |
| POST | `/orgs/:orgId/addons/:addonId/triggers/:tid/enable` | `AddonOrgAdminGuard` | — | Empty response |
| POST | `/orgs/:orgId/addons/:addonId/triggers/:tid/disable` | `AddonOrgAdminGuard` | — | Empty response |
| GET | `/orgs/:orgId/addons/:addonId/triggers/:tid/script-runs` | `AddonOrgAdminGuard` | Query `limit` (1–100, default 20) | `TriggerScriptRunList` |
| GET | `/orgs/:orgId/addons/:addonId/triggers/:tid/fires` | `OrgAccessGuard` | Query `limit` (1–100, default 20) | `{ items: TriggerFire[] }` |
| POST | `/orgs/:orgId/addons/:addonId/triggers/:tid/scripts/test` | `AddonOrgAdminGuard` | `TriggerScriptTestRequest` body | Script test result |

Trigger views compute target health against thread membership; a missing thread target produces a non-empty `warnings[]`. The platform trigger owner id is accepted without an installed add-on check for patch/delete/archive/restore/enable/disable/script-runs/scripts-test and create; install-scoped checks apply to other add-ons.

### Add-on sources

| Method | Path | Access | Key inputs | Response |
| --- | --- | --- | --- | --- |
| GET | `/orgs/:orgId/addons/:addonId/source-kinds` | `OrgAccessGuard` | — | `{ kinds: [{ id, title, connection?, mount: "cloud" \| "git", accountIds[], attached, supportsRootMount?, rootTitle? }] }` |
| POST | `/orgs/:orgId/addons/:addonId/source-kinds/:sourceKindId/browse` | `OrgAccessGuard` | `{ folderId?, accountId? }` | `{ entries: unknown[] }` |
| POST | `/orgs/:orgId/addons/:addonId/source-kinds/:sourceKindId/attach` | `OrgAccessGuard` | `{ folderId, name?, accountId?, destinationPath?, operationId? (uuid), hostId? }` | `Source` |
| GET | `/orgs/:orgId/addons/:addonId/sources` | `OrgAccessGuard` | — | `{ sources: Source[] }` |
| DELETE | `/orgs/:orgId/addons/:addonId/sources/:sourceId` | `OrgAccessGuard` | Optional body `{ deleteFiles?, confirmedPaths? }` | `204`; `404` if the source is not attached to the add-on |
| POST | `/orgs/:orgId/addons/:addonId/sources/:sourceId/refresh` | `OrgAccessGuard` | Optional `X-Surface-Host-Id` header | `{ source, state, conflicts[] }`; `404` if the add-on is not enabled |

### Diagnostics and events

| Method | Path | Access | Response |
| --- | --- | --- | --- |
| GET | `/orgs/:orgId/addons/:addonId/logs` | `OrgAccessGuard` | `{ items: LogLineView[], cursor? }`; lines have `seq`, `at`, `level` (`debug`/`info`/`warn`/`error`), `message`, `fields` |
| GET | `/orgs/:orgId/addons/:addonId/logs/stream` | `OrgAccessGuard` | SSE stream (`retry: 3000`, `event: log` every second with new lines; `text/event-stream`, no-cache) |
| GET | `/orgs/:orgId/addons/:addonId/metrics` | `OrgAccessGuard` | `MetricsView` (`addonId`, `generatedAt`, `counters[]`): instance state, restarts, `addons_rpc_total` by outcome, manifest contribution count |
| GET | `/orgs/:orgId/addons/:addonId/data/export` | `OrgAddonAdminGuard` | `{ addonId, exportedAt, tables }` |
| GET | `/orgs/:orgId/addons/events` | `OrgAccessGuard` | SSE stream of `platform:addons:*` events; event names like `addon.state_changed`, `addon.update_available`, `addon.consent_required`; queue capped at 256, keep-alive every 15s |

### Add-on routes and viewers

| Method | Path | Access | Notes |
| --- | --- | --- | --- |
| GET/POST/PUT/PATCH/DELETE | `/orgs/:orgId/addons/:addonId/r/*` | `OrgAccessGuard` | Resolves a route in the add-on route table by method and sub-path; `404 not_found` if absent. Routes with `role: "admin"` require `org.update` (`403 permission_denied` otherwise); routes with `role: "admin"` and `exposure: "public"` are rejected. Request bodies over the route's `bodyLimitKb` return `413`; bodies failing the route's request schema return `400` with field issues. Responses use the add-on route result `{ status, headers?, body? }`; string bodies pass through as text, objects as JSON |
| GET | `/orgs/:orgId/addon-viewers` | `OrgAccessGuard` | `{ viewers: [{ addonId, id, title, extensions[], route, mode: "view" \| "edit", create, createLabel?, icon? }] }` |

Public add-on routes (`/addons/public/:orgId/:addonId/r/*`) are separate, unauthenticated, rate-limited routes covered in [Integrations](/api/rest/integrations/).

## Plugins

Plugin routes under `/orgs/:orgId/plugins` use `OrgAccessGuard`; install, update, grants, approvals, options, and remove also require `OrgUpdateGuard`. Registry routes under `/plugin-registries` and the global `/plugin-catalog` are not org-path scoped and rely on a user session.

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| GET | `/orgs/:orgId/plugins` | — | `PluginListItem[]` (`{ plugin, diagnostics[] }`); plugin summary includes source, revision, path/dataPath, format, `grants` per class (`content`/`process`/`network`), `options`, registry/catalog reference, component summaries with status `native`/`inert`/`blocked_by_grant`/`dropped`, and counts (skills, hooks, MCP servers, agents, commands, LSP servers) |
| POST | `/orgs/:orgId/plugins/catalog-check` | `{ registryId, pluginName }` | `PluginCatalogEntry` (installability, unsupported reason, install source, compatibility summary) |
| POST | `/orgs/:orgId/plugins/install` | `source?` or `path?`, plus `ref?`, or `registryId` + `pluginName` | `201` `PluginMutationResponse` |
| POST | `/orgs/:orgId/plugins/:name/update` | `{ ref? }` | `PluginMutationResponse` |
| PUT | `/orgs/:orgId/plugins/:name/grants` | `{ classes: ("content" \| "process" \| "network")[] }` | `{ plugin }` |
| POST | `/orgs/:orgId/plugins/:name/approvals` | `{ serverId }` | `201` `{ plugin }` (approves an MCP server declared by the plugin) |
| PUT | `/orgs/:orgId/plugins/:name/options` | `{ key, value: string \| number \| boolean }` | `{ plugin, diagnostics[] }` |
| DELETE | `/orgs/:orgId/plugins/:name` | Query `deleteData=true`/`1` | `204` |
| GET | `/plugin-registries` | — | `PluginRegistrySummary[]` (`id`, `name`, `kind: "claude-marketplace"`, `source`, `path`, `revision?`, `lastSyncAt?`, `lastError?`, timestamps) |
| POST | `/plugin-registries` | `{ source, kind? }` | `201` `PluginRegistrySummary` |
| POST | `/plugin-registries/:id/refresh` | — | `PluginRegistrySummary` |
| DELETE | `/plugin-registries/:id` | — | `204` |
| GET | `/plugin-catalog` | Query `q?`, `registryId?` | `PluginCatalogEntry[]` |

Plugin concepts are documented in [Plugins](/integrations/plugins/).

## Apps and app catalog

`AppsController` and `AppsCatalogController` use `OrgAccessGuard`. Errors use the standard envelope with lowercase `errorCode` and `Cache-Control: no-store`: `kind_unknown` (`404`), `app_not_found` (`404`), `invalid_fields` (`422` on create/update field validation, with per-field codes in `details.fields`: `required`/`pattern`/`type`/`option`/`unknown`), `app_required` (`409`), `account_referenced` (`409` with holders in `details.holders`), `insufficient_scopes`, `identity_mismatch`, and provider failures (`502`).

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| GET | `/orgs/:orgId/apps/catalog` | — | `{ providers: ProviderCatalogEntry[] }` with app kinds (`fields`, `help.steps`, `consoleUrl`, endpoints, capabilities) and account kinds (`requiresApp`, `inputs`, `scopes.options/defaults`, access keys, endpoints, capabilities) |
| GET | `/orgs/:orgId/apps` | Query `kind?` | `{ apps: AppView[] }`; `AppView` has `id`, `kind`, `label`, `status` (`configured`/`invalid`), `lastError`, `values`, `secretFields`, `endpoints` (`redirectUri?`, `webhookUrl?`), `verifiedAt`, timestamps |
| POST | `/orgs/:orgId/apps` | `{ kind, label (≤120), values?, secrets? }` | `{ app: AppView }` |
| GET | `/orgs/:orgId/apps/:appId` | — | `{ app: AppView }` |
| PATCH | `/orgs/:orgId/apps/:appId` | `{ label?, values?, secrets? }` (null secret clears) | `{ app: AppView }` |
| DELETE | `/orgs/:orgId/apps/:appId` | — | `204` |
| POST | `/orgs/:orgId/apps/:appId/verify` | — | `200` `{ app: AppView }`; verification failure marks the app `status: "invalid"` with `lastError` rather than throwing for provider errors |

Connect sessions, OAuth callbacks, public launch pages, and app webhooks are in [Integrations](/api/rest/integrations/).

## MCP servers

`McpController` uses `OrgAccessGuard`; `reload`, server upsert/remove, state, and restart also require `OrgUpdateGuard`. `ListOrgMcpResponse` (`GET /orgs/:orgId/mcp`) lists live servers (connected or failed to start) with `serverId`, `transport` (`stdio`/`http`/`sse`), `connected`, `toolCount`, `tools[]`, `resources[]`, and optional `error` when not connected. Config responses add `enabled`, transport fields (`command`, `args`, `env` for stdio; `url`, `headers` for http/sse), `lastCheck?`, runtime `error?`, `origin` (`org` or plugin with name/status/inert reason), `disabledByUser?`, and `requiredGrant?`.

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| GET | `/orgs/:orgId/mcp` | — | `{ servers: McpLiveServer[] }` |
| GET | `/orgs/:orgId/mcp/config` | — | `{ servers: McpConfigServer[] }` |
| POST | `/orgs/:orgId/mcp/reload` | — | `{ servers: McpConfigServer[] }` |
| PUT | `/orgs/:orgId/mcp/servers/:serverId` | `transport` plus `command` for stdio or `url` for http/sse; optional `enabled`, `args`, `env`, `headers` | `{ server: McpConfigServer }` |
| DELETE | `/orgs/:orgId/mcp/servers/:serverId` | — | `204` |
| PUT | `/orgs/:orgId/mcp/servers/:serverId/state` | `{ enabled: boolean }` | `{ servers: McpConfigServer[] }` |
| POST | `/orgs/:orgId/mcp/servers/:serverId/restart` | — | `{ servers: McpConfigServer[] }` |

Validation rejects stdio without `command` and http/sse without `url`. See [MCP](/integrations/mcp/).

## Browser

`BrowserController` uses `OrgAccessGuard` and takes the org from the route path. Settings, allowlist, engine install/state/remove, and website credential changes require `OrgUpdateGuard`; login-attempt read/input requires `DeskWriteGuard`. Settings and credentials are stored per organization; host-targeted operations include a `hostId`.

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| GET | `/orgs/:orgId/browser` | — | Organization browser status/configuration |
| PUT | `/orgs/:orgId/browser/settings` | `{ defaultEngine }` (`auto` or engine id) | `{ defaultEngine }` |
| POST | `/orgs/:orgId/browser/allowlist` | `{ hostId, engineId }` | `{ engineId }` |
| PUT | `/orgs/:orgId/browser/engines/:engineId/state` | `{ hostId, enabled }` | `{ engineId, enabled }` |
| DELETE | `/orgs/:orgId/browser/engines/:engineId` | Query `hostId` | `{ engineId }` |
| GET | `/orgs/:orgId/browser/engines/:engineId/versions` | Query `hostId` | `{ versions: unknown[] }` |
| POST | `/orgs/:orgId/browser/install` | `{ hostId, engine, stealth? (default false), version? }` | SSE stream with `progress`, `done { ok: true }`, or an `error` event carrying the standard error envelope |
| POST | `/orgs/:orgId/browser/tools/agent-browser/check-update` | `{ hostId }` | `{ installed: string \| null, latest, updateAvailable }` |
| POST | `/orgs/:orgId/browser/tools/agent-browser/install` | `{ hostId, version? }` | `{ path, version, commands[] }` |
| GET | `/orgs/:orgId/browser/credentials` | — | Stored website credentials (secrets not returned) |
| PUT | `/orgs/:orgId/browser/credentials/:credentialId` | `name`, `loginUrl` (https), `username`, selectors (`usernameSelector`, `passwordSelector`, `submitSelector`), at least one of `successCookieName` / `successSelector`, optional `preLoginSelector`, `successUrlPathPrefix` (default `/`), challenge selectors, `egressHosts[]`, `password?` | Credential record |
| DELETE | `/orgs/:orgId/browser/credentials/:credentialId` | — | `{ deleted: boolean }` |
| POST | `/orgs/:orgId/browser/credentials/:credentialId/reset` | — | Reset credential status |
| GET | `/orgs/:orgId/browser/credentials/:credentialId/attempt` | Query `threadId?` | Active login attempt reference (or none) |
| POST | `/orgs/:orgId/browser/credentials/:credentialId/attempt/:attemptId/input` | At least one of `code`, `cookies`, or `username` + `password` | `{ accepted: true }` with no-store/no-referrer headers |

Browser concepts and the UI flow are in [Browser](/integrations/browser/).
