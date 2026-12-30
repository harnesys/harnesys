---
title: "Organizations, members, and settings API"
order: 11
description: "REST endpoints for organizations, settings, members and invites, departments, actors, approvals, prompts, mode presets, vault, capacity, governance rules, toolchain, usage, and accounts."
---

# Organizations, members, and settings API

All paths are relative to the API base (`/api` by default). Organization-scoped routes use `/orgs/:orgId/...`; the path org is authoritative and a conflicting `X-Org-Id` header returns `403`. Most routes require a session (`Authorization: Bearer <token>`); the global session guard resolves capabilities from the caller's membership in the path organization. Several controllers also check capabilities inside their use cases (`org.read`, `org.update`, `org.delete`, `member.*`, `desk.read`, `desk.write`). Role presets are listed in [Members](/security/members/) and [Authentication](/api/auth/).

## Organizations

`MachineOrgEntry` is `{ orgId, name, description, color?, role: "relay" | "worker", relayUrl? }`. `GET /orgs` returns `{ orgs: MachineOrgEntry[], activeOrgId }` for the caller's memberships. Creating an organization creates it as a relay org, bootstraps its database and settings, attaches `workspacePath` as the default source (or ensures a workspace), creates the local default execution profile, and grants the creator the owner capability set.

| Method | Path | Access | Key inputs | Response |
| --- | --- | --- | --- | --- |
| GET | `/orgs` | Session | — | `{ orgs, activeOrgId }` |
| POST | `/orgs` | Session | `name`, optional `workspacePath` | `201` `MachineOrgEntry` |
| PATCH | `/orgs/:id` | `org.update` | At least one of `name`, `description` (≤500), `color` (color or hex) | `MachineOrgEntry` |
| DELETE | `/orgs/:id` | `org.delete` | — | `204` |
| POST | `/orgs/:id/activate` | `org.read` | — | `204` |
| GET | `/orgs/:id/active-host` | `org.read` | — | `{ hostId, version }` |
| GET | `/orgs/:id/settings` | `org.read` | — | `OrgSettings` |
| PATCH | `/orgs/:id/settings` | `org.update` | Partial `OrgSettingsPatch` | `OrgSettings` |

`OrgSettings` contains these sections:

| Section | Fields |
| --- | --- |
| General | `defaultModelId`, `skillsSourceAutoLoad` (default `true`), `skillsEnabled` (`true`), `skillsPolicy` (`open` \| `restricted`, default `open`), `maxConcurrentRuns` (positive int or `null`), `orgDailyBudgetUsd` (non-negative or `null`), `workflowAgentConcurrency`, `workflowsEnabled` (`true`), `timezone` (IANA, default `UTC`), `archiveRetention` |
| Archive retention | `enabled` (`false`), `retentionDays` (1–3650, default 30), `schedule` (5-field cron, default `0 3 * * *`), `excludedKinds` (`inbox`, `terminals`, `automations`, `evals`, `workflows`, `workflowRuns`, `dashboards`, `boards`, `issues`, `threads`) |
| Browser | `defaultEngine` (`auto` or engine id) |
| Web search | `provider` (`duckduckgo` default, `searxng`), `searxngUrl`, `maxResults` (1–20, default 8) |
| Toolchain | `mode` (`auto` \| `custom`), `shell`, `node`, `python`, `rust`, `go`, `extraPathDirs[]`, `commandOverrides` |
| Delivery | `liveFlushMs` (50–2000, default 100), `journalBatch` (1–64, default 16) |
| VCS | `commitModelId`, `commitInstructions` (≤4000 chars, default Conventional Commits guidance) |
| Onboarding | `starterBoardSeeded` (`false`) |
| Auto mode | `enabled` (`false`), `modelId` (`''` = automatic decision-then-chat resolution), `prompt` (`''` = built-in policy, ≤8000 chars) |

Changing toolchain settings invalidates the org toolchain and LSP caches.

## Members and invites

| Method | Path | Access | Key inputs | Response |
| --- | --- | --- | --- | --- |
| GET | `/orgs/:orgId/members` | `member.read` | — | `MemberView[]` (`userId`, `login`, `name`, `color`, `capabilities`, `updatedAt`) |
| POST | `/orgs/:orgId/members/invites` | `member.invite` | `capabilities` (non-empty array of known capability names) | `201` `{ inviteId, code }`; code is single-use and expires after 24 hours |
| GET | `/orgs/:orgId/members/invites` | `member.invite` | — | `MemberInviteView[]` (`inviteId`, `code`, `capabilities`, `createdAt`, `expiresAt`, `usedAt`, `createdBy`, `status`: `active`/`expired`/`accepted`) |
| DELETE | `/orgs/:orgId/members/invites/:inviteId` | `member.invite` | — | `204` |
| PATCH | `/orgs/:orgId/members/:userId` | `member.manage` | `capabilities` (non-empty known capabilities) | `{ userId, orgId, capabilities, updatedAt }` |
| GET | `/orgs/:orgId/members/:userId/departure-impact` | `member.manage` | — | `DepartureImpact` (`actorId`, `units[]`, `openAssignments`, `ownedAgents[]`, `chatThreads`, `ownedChatThreads`, `escalationSteps[]`) |
| DELETE | `/orgs/:orgId/members/:userId` | `member.manage` | Query `acknowledge=true` to confirm when impact exists | `204` |
| POST | `/orgs/:orgId/members/:userId/reset-password` | `member.manage` | — | `201` `{ userId, temporaryPassword }`; existing sessions for the user are revoked |
| POST | `/invites/preview` | **Public** | `{ code }` | `{ orgId, capabilities, expiresAt }`; invalid/used/expired invites fail with an invalid-invite error |
| POST | `/invites/accept` | **Public** | `{ code, login, password }` | `{ userId, orgId }`; creates the user if needed, adds the membership with the invite's capabilities, and marks the invite used |

## Departments, structure, and actors

Departments form a parent/child tree with kinds `division`, `department`, `team`, `squad`. A department has `name`, optional `kind`, `description`, `parentId`, and `leadActorId`. Members are actors with role `lead` | `deputy` | `member`, `isPrimary`, and `joinedAt`. Reads require `desk.read`; creates/updates/deletes/membership changes require `member.manage`.

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| GET | `/orgs/:orgId/departments` | — | `{ items: DepartmentPublic[] }` |
| GET | `/orgs/:orgId/departments/:departmentId` | — | `DepartmentPublic` |
| GET | `/orgs/:orgId/departments/:departmentId/chain` | Query `mode=accountable` (default) or `any` | `{ departmentId, mode, steps[], resolved, issues[] }`; step statuses are `active`, `leaderless`, `departed-lead`, `cycle` |
| POST | `/orgs/:orgId/departments` | `name`, optional `kind`, `description`, `parentId`, `leadActorId` | `201` `DepartmentPublic` |
| PATCH | `/orgs/:orgId/departments/:departmentId` | Partial of create fields | `DepartmentPublic` |
| DELETE | `/orgs/:orgId/departments/:departmentId` | — | `204` |
| POST | `/orgs/:orgId/departments/:departmentId/members` | `actorId`, `role` (default `member`), `isPrimary` (default `false`) | `201` `DepartmentPublic` |
| PATCH | `/orgs/:orgId/departments/:departmentId/members/:actorId` | `role?`, `isPrimary?` | `DepartmentPublic` |
| DELETE | `/orgs/:orgId/departments/:departmentId/members/:actorId` | — | `204` |
| GET | `/orgs/:orgId/actors` | Query `query?`, `kind?` (`user`/`agent`), `status?` (`active`/`inactive`/`departed`), `includeDeparted` (default false), `includeDelegates` (default false), `cursor?`, `limit` (1–200, default 50) | `{ items: ActorPublic[], nextCursor }` |
| GET | `/orgs/:orgId/actors/me` | — | `ActorPublic` for the caller |
| GET | `/orgs/:orgId/actors/:actorId` | — | `ActorPublic` |

`ActorPublic` includes identity (`id`, `agentId`, `kind`, `displayName`, `handle`, `avatar`, `color`, `status`), `presence`, `lastSeenAt`, `assignable`, `units[]` (role and primary flag), `openAssignments`, and `owner`.

## Approvals

`ApprovalsController` is mounted at `/api/orgs/:orgId/approvals` with `OrgAccessGuard`. Listing and reading approvals require a user session that resolves to an actor record and is eligible to decide the approval; creating requires `DeskWriteGuard` plus `desk.write`; deciding requires an eligible decision actor. Ineligible actor decisions return `403 APPROVAL_FORBIDDEN`; unknown approval ids return `404 ENTITY_NOT_FOUND`.

| Method | Path | Access | Key inputs | Response |
| --- | --- | --- | --- | --- |
| `GET` | `/orgs/:orgId/approvals` | `OrgAccessGuard` (eligible approver view) | Query `status?` (`pending`/`approved`/`denied`/`cancelled`/`superseded`), `includeArchived?` (`true`/`false`), `limit?` (1–500, default 50) | `{ items: ApprovalPublic[] }` |
| `POST` | `/orgs/:orgId/approvals` | `DeskWriteGuard` + `desk.write` | `runId` (uuid), `agentId` (uuid), `interruptId`, `kind` (`tool`/`spend`/`memory`/`question`/`file_access`/`agent_change`), `question`, `options[]` (`approve`/`approve_once`/`deny`/`block_path`/`close`), optional `threadId`, `context` | `201` `ApprovalPublic` |
| `GET` | `/orgs/:orgId/approvals/:approvalId` | `OrgAccessGuard` (eligible approver) | — | `ApprovalPublic` |
| `POST` | `/orgs/:orgId/approvals/:approvalId/decide` | `OrgAccessGuard` (eligible decision actor) | `decision` (`approve`/`approve_once`/`deny`/`block_path`/`close`), `surface` (`web`/`telegram`/`push`/`system`), optional `note`, `rule` (`exact`/`program`/`prefix` command rule or `file-path` rule), `scope` (`once`/`run`/`always`), `extend` (positive int) | `200` `{ winner, status, resumed, resumeState }` (`resumeState`: `decided`/`applied`) |

`ApprovalPublic` reports id, run/agent/thread ids, `interruptId`, kind, question, options, context, status, nullable target and decider refs, decision sequence, timestamps, and `archivedAt`. Approvals are also surfaced through the [Inbox](/desk/inbox/) and the `approval` events-watch topic; see [Realtime channels](/api/realtime/).

## Connected accounts (apps)

`AccountsController` uses `OrgAccessGuard` and returns app-platform accounts. Errors use the standard error envelope with lowercase `errorCode`, field errors in `details.fields`, holders in `details.holders`, and `Cache-Control: no-store`.

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| GET | `/orgs/:orgId/accounts` | Query `kind?`, `appId?`, `status?` (`connected`/`expired`/`error`), `scopes?` (comma-separated; all must be covered) | `{ accounts: AccountView[] }` |
| GET | `/orgs/:orgId/accounts/:accountId` | — | `{ account: AccountView }` |
| PATCH | `/orgs/:orgId/accounts/:accountId` | `label?` (≤120), `config?` | `{ account: AccountView }` |
| DELETE | `/orgs/:orgId/accounts/:accountId` | — | `204`; `409 account_referenced` with `holders` when another feature uses it |
| POST | `/orgs/:orgId/accounts/:accountId/verify` | — | `200` `{ account: AccountView }` after a successful provider verification; failures mark the account and return the standard error envelope with the provider error code in `errorCode` |

`AccountView` excludes secrets: it reports `secretFields`, `fields`/`config` values, `status`, `lastError`, `scopes`, `expiresAt`, endpoints, `verifiedAt`, and timestamps. App definitions and connect flows are in [Add-ons, plugins, apps, and MCP API](/api/rest/addons/#apps-and-app-catalog) and [Integrations](/api/rest/integrations/).

## Prompts, mode presets, and presets

Prompt routes use `OrgAccessGuard` and `DeskReadGuard`; create, update, and delete also require `AgentManageGuard`. Mode preset routes accept a session and org path without an organization guard.

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| GET | `/orgs/:orgId/prompts` | Query `agentId?` | `{ prompts: Prompt[] }`; each has `id`, `name`, `description`, `summary`, `scope` (`{ kind: "org" }` or `{ kind: "agents", agentIds[] }`), `origin` (`custom` or `plugin` with plugin name), `canEdit`, `canDelete`, timestamps |
| POST | `/orgs/:orgId/prompts` | `name` (≤80; no `/`, `\`, `:`, newlines), `description` (1–20000), `scope?` (default org) | `201` `Prompt` |
| PATCH | `/orgs/:orgId/prompts/:id` | Any of `name`, `description`, `scope` (at least one) | `Prompt` |
| DELETE | `/orgs/:orgId/prompts/:id` | — | `204` |
| GET | `/orgs/:orgId/mode-presets` | — | `{ items: ModePresetPublic[] }` |
| POST | `/orgs/:orgId/mode-presets` | `id` (kebab-ish, max 48, not `default`), `name` (1–80), optional `description`, `instructions` (≤6000), `skills[]`, `tools[]`, `packs`, `disabledTools[]`, `exposure`, `permissions` (`tool:<name>`/`tool:<name>:<action>` → `allow`/`ask`/`deny`), `installedByDefault` | `201` `ModePresetPublic` |
| PATCH | `/orgs/:orgId/mode-presets/:id` | Partial body without `id` | `ModePresetPublic` |
| DELETE | `/orgs/:orgId/mode-presets/:id` | — | `204` |

Preset store routes at `/api/presets` are not org-scoped (`/presets` is addressable by `kind/owner/name`) and are documented in [Agents API](/api/rest/agents/#presets). Prompt and mode-preset concepts are covered in [Prompts](/agents/prompts/) and [Modes](/agents/modes/); preset formats in [Presets](/agents/presets/).

## Vault

Vault names match `^[A-Za-z][A-Za-z0-9_-]{0,63}$` and are unique across kinds. Secret values are write-only; variables return their value on list. Vault routes use `OrgAccessGuard`; `GET` requires `secret.read`, and `PUT`/`DELETE` require `secret.write` (checked by the use cases).

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| GET | `/orgs/:orgId/vault` | — | `{ items: VaultEntry[] }`; entries have `name`, `kind` (`secret`/`variable`), `updatedAt?`, and `value` only for variables |
| PUT | `/orgs/:orgId/vault/:name` | `{ kind: "secret" \| "variable", value }` (`value` non-empty) | `VaultEntry` (value present only for variables); `409` if the name exists under the other kind |
| DELETE | `/orgs/:orgId/vault/:name` | — | `204` |

## Capacity, usage, and limits

| Method | Path | Access | Key inputs | Response |
| --- | --- | --- | --- | --- |
| GET | `/orgs/:orgId/capacity` | `OrgAccessGuard` | — | `{ items: CapacityEntry[] }` across scopes `organization`, `board`, `column`, `agent`, `provider`, `model` and scales `runs`/`llm`; each entry reports limit, usage, queued, `overLimit`, and `owner` |
| GET | `/orgs/:orgId/usage` | `OrgAccessGuard` | Query `groupBy?`, `from?`, `to?` (ISO dates), `agents?`, `models?` (comma-separated ids) | `UsageReport` (`rows`, `totals`, `byMember`, `byModel`, `byPurpose`, `byKind`, `pricing` coverage, `range`) |
| GET | `/orgs/:orgId/usage/runs` | `OrgAccessGuard` | `from?`, `to?`, `limit?`, `offset?`, `agents?`, `models?`, `q?` | Run usage report |
| GET | `/orgs/:orgId/usage/issues` | `OrgAccessGuard` | Same filters as runs | Issue usage report (`rows`, `totals`, `rowsTotal`) |
| GET | `/orgs/:orgId/usage/runs/:runId` | `OrgAccessGuard` | — | Usage detail for one run |
| POST | `/orgs/:orgId/usage/reprice` | `OrgUpdateGuard` | `{ from?, to?, modelId?, dryRun? }` | `{ dryRun, scanned, updated, skipped, totalCostUsd, byModel[] }` |
| PUT | `/orgs/:orgId/usage/price-overrides` | `OrgUpdateGuard` | `{ modelId, inputPer1M, outputPer1M }` (non-negative) | `{ modelId, inputPer1M, outputPer1M }` |
| GET | `/orgs/:orgId/usage/price-overrides` | `OrgAccessGuard` | — | `{ overrides: [{ modelId, inputPer1M, outputPer1M }] }` |
| DELETE | `/orgs/:orgId/usage/price-overrides/:modelId` | `OrgUpdateGuard` | — | `{ removed: boolean }` |

`UsageReport.rows` group tokens (`inputTokens`, `outputTokens`, `cacheReadTokens`, `cacheWriteTokens`, `reasoningTokens`, uncached/cached input, `totalTokens`), `costUsd`, `unpriced`, `zeroPriced`, `calls`, `runs`, and optional status/outcome fields. See [Usage](/models/usage/) for the UI and metering model and [Limits](/agents/limits/) for run limits.

## Permission rules, file rules, and content guard

| Method | Path | Access | Key inputs | Response |
| --- | --- | --- | --- | --- |
| GET | `/orgs/:orgId/permission-rules` | `OrgAccessGuard` | Query `agentId?` (uuid), `kind?` (`fs-path`/`shell-cmd`/`op`/`ssh-host`/`net-host`) | `{ items: PermissionRulePublic[] }` |
| POST | `/orgs/:orgId/permission-rules` | `OrgAccessGuard` | `agentId?`, `hostId?`, `kind` (`fs-path`, `shell-cmd`, or `net-host`), `pattern` (trimmed; `fs-path` must start with `/`; `net-host` is a hostname, `*.example.com`, IP, or `*`), `action?` (`read`/`edit`; defaults to `read` on create and is always `read`/`edit` on read), `effect` (`allow`/`deny`) | `204` with no body |
| DELETE | `/orgs/:orgId/permission-rules/:ruleId` | `OrgAccessGuard` | — | `204` |
| GET | `/orgs/:orgId/file-rules` | `OrgAccessGuard` | — | `{ items: FileRulePublic[] }` |
| POST | `/orgs/:orgId/file-rules` | `OrgAccessGuard` | `agentId?`, `hostId?`, `pathPattern`, `action`, `effect` | `201` `FileRulePublic` |
| DELETE | `/orgs/:orgId/file-rules/:ruleId` | `OrgAccessGuard` | — | `204` |
| GET | `/orgs/:orgId/content-guard` | `OrgAccessGuard` | — | `ContentGuardStatus` |
| PUT | `/orgs/:orgId/content-guard` | `OrgAccessGuard` | Full `GuardPolicy` | `200` `ContentGuardStatus` |
| POST | `/orgs/:orgId/content-guard/scan` | `OrgAccessGuard` | `{ text (1–40000), tool?, target? }` | `200` `GuardInspection` (`hits[]`, `threshold`, `flagged`, optional `verdict`) |
| POST | `/orgs/:orgId/content-guard/trusted-paths` | `OrgAccessGuard` | `{ path (1–1000) }` | `200` `ContentGuardStatus` |
| GET | `/orgs/:orgId/content-guard/findings` | `OrgAccessGuard` | Query `seam?`, `action?` (`pass`/`tag`/`quarantine`/`block`/`skipped`), `label?`, `limit` (1–200, default 50) | `{ findings, counts }` |
| DELETE | `/orgs/:orgId/content-guard/findings` | `OrgAccessGuard` | — | `{ deleted }` |
| POST | `/orgs/:orgId/content-guard/findings/:findingId/release` | `OrgAccessGuard` | — | `{ finding }` (records `releasedBy` from the session principal) |
| DELETE | `/orgs/:orgId/content-guard/findings/:findingId/release` | `OrgAccessGuard` | — | `{ finding }` |
| GET | `/orgs/:orgId/content-guard/releases` | `OrgAccessGuard` | — | `{ releases: GuardRelease[] }` |
| DELETE | `/orgs/:orgId/content-guard/releases/:contentHash` | `OrgAccessGuard` | — | `{ revoked: boolean }` |

`ContentGuardStatus` reports `policy`, nullable `decisionModel` (`{ provider, model }`), `spendToday` (`{ calls, usd }`), and `checks` (`instructions`, `rules[]`, `criteria[]`). `GuardPolicy` includes `enabled` (default `false`), `mode` (`dry_run` by default), seams (`tool_output`, `external_event`, `trigger_event`, `memory_fact`, `skill`), `modelId?`, `threshold` (default 0.75), scan budgets (`charsPerScan`, `batchesPerRun`, `batchesPerDay`, `usdPerDay`), `heuristics`, `sampleEveryN`, tool include/exclude names, `trustedPaths`, `signalFloors`, `onHit` (`tag`/`quarantine`), `rules`, `rubric`, retention/release days, timeout, cache hours, excerpt size, and `overrides` (partial policy patches targeted at an `agent`, `trigger` instance, or `thread`; applied organization → agent → trigger → thread). See [Content guard](/security/guard/) and [Permission rules](/tools/permissions/).

## Toolchain and capabilities

Capability and tool catalog routes use `OrgAccessGuard`. Toolchain routes use `OrgAccessGuard`; refresh and runtime install/update/reinstall/remove require `OrgUpdateGuard`.

| Method | Path | Access | Key inputs | Response |
| --- | --- | --- | --- | --- |
| GET | `/orgs/:orgId/capabilities` | `OrgAccessGuard` | — | `{ capabilities: PackCatalogEntry[] }` with pack name/version, description, optional icon, settings flag, tools (`name`, `description`, optional input/output schemas and action gates), and skills |
| GET | `/orgs/:orgId/tools` | `OrgAccessGuard` | — | `{ tools: OrgTool[] }` (`name`, `description`, `group?`, optional schemas) |
| GET | `/orgs/:orgId/toolchain` | `OrgAccessGuard` | — | `ToolchainDiscovery` (`shells[]`, `runtimes[]`, `activeRuntimes`, `installers`, `effectiveDirs[]`, `commands[]`, `mode`) |
| POST | `/orgs/:orgId/toolchain/refresh` | `OrgUpdateGuard` | — | `200` `ToolchainDiscovery` |
| POST | `/orgs/:orgId/toolchain/runtimes` | `OrgUpdateGuard` | `{ language: "node" \| "python" \| "rust" \| "go", version }` (version pattern `^[A-Za-z0-9][A-Za-z0-9._+-]*$`) | `200` `{ runtime, changed: true, discovery }` |
| POST | `/orgs/:orgId/toolchain/runtimes/:language/:runtimeId/reinstall` | `OrgUpdateGuard` | — | `200` `{ runtime, changed: true, discovery }` |
| POST | `/orgs/:orgId/toolchain/runtimes/:language/:runtimeId/update` | `OrgUpdateGuard` | — | `200` `{ runtime, changed, discovery }` |
| DELETE | `/orgs/:orgId/toolchain/runtimes/:language/:runtimeId` | `OrgUpdateGuard` | — | `204` |

Runtime entries include `id`, `language`, `manager`, `version`, `binDir`, and supported `actions` (`update`/`reinstall`/`remove`). Commands report `command`, optional `serverId`, `resolvedPath`, and source (`override`/`path`/`missing`). See [Languages](/workspace/languages/).

## Escalation policies and events

Escalation policy and event routes live under `/api/orgs/:orgId/escalation-policies` and `/api/orgs/:orgId/escalation-events`. Their endpoints, policy targets/actions, and error codes are documented in [Boards, issues, and dispatch API](/api/rest/boards/#escalations).

## EULA

| Method | Path | Access | Key inputs | Response |
| --- | --- | --- | --- | --- |
| GET | `/eula` | **Public** | — | `{ agreement: { id, version, publishedAt }, consent: { agreementId, acceptedAt } \| null }` |
| POST | `/eula/accept` | **Public** | `{ agreementId }` | `200` `EulaStatus` |

Errors across this page use the standard exception envelope (apps errors carry lowercase `errorCode` plus `details.fields`/`details.holders`): `401` for missing/expired session, `403` for missing capabilities or org mismatch, `404`/`400` for unknown ids or validation failures, and `409` for conflicts such as vault kind collisions or referenced accounts.
