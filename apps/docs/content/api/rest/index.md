---
title: "REST reference"
order: 4
description: "Controller groups, URL scoping, pagination and filtering conventions, and naming rules for the REST API."
---

# REST reference

REST controllers live in `apps/server/src/app/api/rest` and are listed in `API_CONTROLLERS` in `api.controllers.ts`. Every controller route is mounted under the configured API prefix (default `/api`) and passes through the global session guard unless marked `@Public()`. Route paths below omit `/api`.

## Controller groups

Deep references for the main resource groups are split across the REST pages. Other groups summarize their scope here and link to their owning section when one exists.

| Group | Controllers and base paths | Details |
| --- | --- | --- |
| Agents | `agents` (`/orgs/:orgId/agents`), `agent-hooks` (`/orgs/:orgId/agents/:agentId/hook-runs`, `/hooks/test`), `presets` (`/presets`), `mode-presets` (`/orgs/:orgId/mode-presets`) | [Agents API](/api/rest/agents/) |
| Threads and runs | `threads`, `thread-archive`, `thread-delete-impact`, `thread-members`, `thread-sync`, `thread-history`, `thread-issue`, `thread-attachments`, `thread-files`, `thread-compact`, `thread-export`, `thread-message-queue`, `thread-message-ratings`, `thread-raw-model-requests` | [Threads and runs API](/api/rest/threads/) |
| Boards and issues | `boards`, `issues`, `labels`, `issue-assignments`, `issue-dispatch`, `issue-escalations`, `escalation-policies`, `escalation-events` (`/orgs/:orgId/boards`, `/issues`, `/labels`, `/issues/:issueId/*`, `/escalation-policies`, `/escalation-events`) | [Boards, issues, and dispatch API](/api/rest/boards/) |
| Automations and workflows | `automations` (`/orgs/:orgId/automations`), `feeds` (`/orgs/:orgId/feeds`), `workflows` (`/orgs/:orgId/workflows`), `workflow-runs` (`/orgs/:orgId/workflow-runs`), `workflow-human` (`/orgs/:orgId/workflow-human-tasks`), `workflow-artifacts` (`/orgs/:orgId/workflow-artifacts`) | [Automations API](/api/rest/automations/) |
| Organizations and identity | `orgs` (`/orgs`, `/orgs/:id/settings`, `/activate`, `/active-host`), `members` and `invites` (`/orgs/:orgId/members`, `/invites`), `session` (`/session`), `identity-links` (`/identity/links`), `audit` (`/orgs/:orgId/audit`), `eula` (`/eula`) | [Authentication](/api/auth/), [Organizations API](/api/rest/org/) |
| Org work structures | `departments` (`/orgs/:orgId/departments`), `actors` (`/orgs/:orgId/actors`), `approvals` (`/orgs/:orgId/approvals`), `inbox` (`/orgs/:orgId/inbox`), `notifications`, `notification-channels`, `notification-settings`, `push-rotation` | [Organizations API](/api/rest/org/), [Inbox](/desk/inbox/) |
| Sources and workspace | `sources`, `source-vcs`, `source-git`, `source-git-credential`, `source-materialize`, `source-worktrees`, `content`, `content-search`, `content-guard`, `terminals` and `org-terminals`, `workspace`, `lsp`, `previews`, `host-browse`, `file-rules`, `permission-rules` | [Workspace API](/api/rest/workspace/) |
| Knowledge and memory | `knowledge`, `knowledge-org`, `memory` (`/orgs/:orgId/agents/:agentId/memory/*`, pins, semantic facts), `events` (`/orgs/:orgId/events` catalog) | [Knowledge API](/api/rest/knowledge/) |
| Hosts and fleet | `fleet` (`/fleet/*`), `fleet-nodes` (`/fleet/nodes/*`), `placement-queue` (`/fleet/profiles/:profileId/queue`), `hosts`, `host-doctor`, `host-fs`, `host-jobs`, `host-skills`, `discovery` (`/discovery/*`) | [Hosts API](/api/rest/hosts/), [Fleet](/fleet/fleet/) |
| Add-ons, plugins, and apps | `addons` packages/org/triggers/jobs/sources/diagnostics/events/routes/public/viewers, `plugins`, `plugin-registries`, `apps`, `apps-catalog`, `connect`, `apps-hook`, `apps-oauth-callback`, `apps-connect-public`, `integration-routes` | [Add-ons, plugins, apps API](/api/rest/addons/), [Integrations API](/api/rest/integrations/) |
| Models and providers | `providers`, `catalog` (`/catalog`), `model-image`, `model-speech`, `model-transcription`, `model-voices`, `capabilities` (`/orgs/:orgId/capabilities`, `/tools`), `capacity` (`/orgs/:orgId/capacity`) | [Models API](/api/rest/models/), [Models](/models/) |
| Evaluations | `eval-bench`, `eval-bench-lifecycle`, `eval-participant`, `eval-report`, `eval-scorecard`, `eval-suite`, `eval-variant` (`/orgs/:orgId/evals/*`) | [Eval](/workspace/eval/) |
| Observability and usage | `usage`, `audit`, `health`, `events-catalog`, `events-watch` (`/events/watch`), `dashboards` (`/orgs/:orgId/dashboards`) | [Observability API](/api/rest/observability/), [Dashboards](/workspace/dashboards/) |
| System and setup | `health` (`/health`), `eula` (`/eula`), `catalog` (`/catalog`), `skills-search` (`/skills/search`) | [Health and EULA](#system-routes) |

### System routes

`GET /api/health` is public and returns `{ status: "ok", storage }`. `GET /api/eula` reports EULA status and `POST /api/eula/accept` with `{ agreementId }` accepts it; both are public, and a mismatched agreement id returns `400 EULA_VERSION_MISMATCH`. `GET /api/catalog` returns driver defaults and endpoint presets. `GET /api/skills/search` searches skills. OpenAPI metadata for every controller is available at `GET /openapi.json` outside the API prefix.

## Pagination

There is no single pagination mechanism across all controllers. Four patterns appear in the code:

| Pattern | Endpoints and shape |
| --- | --- |
| Cursor with `nextCursor` | `GET /api/orgs/:orgId/actors` (`limit` 1..200 default 50, opaque `cursor`, returns `{ items, nextCursor }`), `GET /api/orgs/:orgId/inbox` (`limit` 1..200 default 50, `cursor`), `GET /api/orgs/:orgId/feeds/:feedId/entries` (`limit` default 30 max 100, opaque `cursor`, `{ items, nextCursor }`), `GET /api/orgs/:orgId/workflow-runs` (`limit` default 50 max 100, `cursor`, `{ items, nextCursor }`). |
| Offset and limit | `GET /api/orgs/:orgId/audit` (`limit` 1..200 default 50, `offset` min 0 default 0), `GET /api/orgs/:orgId/usage/runs` and `/usage/issues` (optional `limit`/`offset`). |
| Limit only | `GET /orgs/:orgId/agents/:agentId/hook-runs` (`limit` 1..100 optional), `GET /orgs/:orgId/escalation-events` (`limit` 1..200 default 100), `GET /orgs/:orgId/workflow-human-tasks` (`limit` 1..100 default 50), `GET /orgs/:orgId/notifications` (`limit` max 500 optional), add-on trigger `fires`/`script-runs` (`limit` 1..100 default 20), feed add-on deliveries (`limit` 1..200 default 40). |
| Sequence and cursor replay | `GET /orgs/:orgId/threads/:threadId/sync?afterThreadSeq=` returns `{ summary, events, cursor, hasMore, deletions, reset }` with up to 5,000 events and 500 deletion ranges per page. `GET /orgs/:orgId/threads/:threadId/history` pages by `beforeThreadSeq`, `fromThreadSeq`+`toThreadSeq`, `aroundThreadSeq`, or `aroundRunId` (mutually exclusive modes; `limitRuns` 1..100), with 20 runs per page, a 1.5 MB page budget, and an 8,000-event range cap. `GET /orgs/:orgId/workflow-runs/:runId/events` and eval events use `fromSeq` or `Last-Event-ID`; workflow runs batch 500 events. |

Most list endpoints return all rows as `{ "items": [...] }` (or a resource-specific wrapper such as `{ "nodes": [...] }`, `{ "board": ... }`). Controllers that do not accept a `limit`, `cursor`, `offset`, or sequence parameter are not paginated; clients should not assume a page envelope. `204` responses from delete/archive/read actions have no body.

## Filtering

Filtering is explicit per endpoint through query parameters validated by Zod:

- **Boolean flags** are strings: `includeArchived=true`, `onlyActive=true`, `excludeFinished=true`, `follow=false`, `unread=true`. Some use `true`/`false` enums, while automations use `archived=1` or `archived=true` and add-on triggers accept `archived=1|true`; an unsupported value fails query validation with `400 VALIDATION_ERROR`.
- **Lists** are comma-separated strings where declared: thread `categories=agents,groups,...`, `excludeIssueStatusKeys=a,b`, usage `agents=...&models=...`, and workflow tags are passed as a single `tag`. Empty entries are dropped for thread and usage lists.
- **Resource scoping** is by path id (`:boardId`, `:issueId`, `:feedId`, `:workflowId`, `:agentId`, `:threadId`), sometimes combined with query filters such as `GET /issues?boardId=&assigneeActorId=&assigneeKind=&includeArchived=` or `GET /threads?issueBoardId=&excludeIssueStatusKeys=`.
- **Text search** uses `query` or `q` where a controller declares it (`GET /actors?query=`, `GET /workflows?query=&tag=&status=`, audit `q`, usage `q`).
- **No generic filter language**: there is no JSON filter body or shared filter DSL. Each query schema is defined in `@harnesys/contracts` or locally in a controller/schema file.

## Naming

- **Paths**: lowercase kebab-case plural resource names under `/api`, with org-scoped resources mounted at `/api/orgs/:orgId/<resources>`. A few machine-scoped controllers sit at the root (`/fleet`, `/presets`, `/session`, `/discovery`) or use the `X-Org-Id` header without an org path (`/threads/:threadId/attachments`, `/events/watch`, `/fleet/nodes`).
- **Parameters**: path params are camelCase with a colon in controller routes (`:orgId`, `:threadId`, `:issueId`, `:statusKey`) and become `{orgId}`, `{threadId}`, etc. in `/openapi.json`. JSON body and response fields are camelCase. IDs are UUID strings unless a controller documents an opaque key (for example terminal session ids or attachment ids are plain strings in contracts).
- **Actions**: state changes that are not plain CRUD are sub-resource POSTs (`POST :id/retry`, `:id/cancel`, `:id/respond`, `:id/reject`, `:id/nudge`, `:id/redispatch`, `:id/escalate`, `:id/compact`, `:id/activate`, `:id/verify`) or nested collections (`POST :id/comments`, `/attachments`, `/dependencies`, `/workflow-runs`, `/worktree`). Archive and unarchive are `PATCH` pairs on almost every resource (`PATCH :id/archive`, `PATCH :id/unarchive`), including boards, issues, threads, feeds, workflows, workflow runs, and dashboards; add-on trigger instances use `POST :tid/archive` and `POST :tid/restore` instead.
- **HTTP methods**: `GET` reads, `POST` creates or invokes commands, `PATCH` applies partial updates or state actions, `PUT` replaces/order-preserves or writes named singletons (for example `/rules/order`, `/statuses/order`, `/preferences`, `/vault/:name`, `/prompts`), and `DELETE` removes resources or relations. Default success codes are `200` for reads and `POST` only when explicitly overridden; unoverridden `POST` returns `201` (Brix `planResponse` defaults POST to 201), `DELETE` and other terminal actions commonly use `204` or `200`. Controllers use `@HttpCode` to set `200`, `201`, `202`, or `204`; `202` is used for accepted thread runs and `201` for resource creation and imports.
- **Organization scope**: whichever of path or `X-Org-Id` is present identifies the org; when both are present they must match. Header-only controllers require `X-Org-Id` and return `400 VALIDATION_ERROR` with `X-Org-Id header is required` when it is missing.
- **Errors**: failures use the shared error envelope described in [Errors](/api/errors/); batch/import results report per-item outcomes in their response DTOs rather than partial HTTP errors.
