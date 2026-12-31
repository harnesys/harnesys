---
title: "Automations API"
order: 8
description: "Endpoints for the automation catalog, Scheduler and Webhook add-on triggers, Feeds, and workflow definitions, runs, human tasks, and artifacts."
---

# Automations API

Automation surfaces combine the core automation catalog (`/api/orgs/:orgId/automations`), add-on trigger instances (Scheduler and Webhook), Feeds, and the workflow definition/run engine. Feature guides are [Schedules](/automation/schedules/), [Webhooks](/automation/webhooks/), [Feeds](/automation/feeds/), and [Workflows](/automation/workflows/).

## Schedules

The Scheduler add-on (`harnesys.scheduler`, trigger kind `scheduler.cron`) stores schedules as add-on trigger instances and evaluates cron in the organization timezone. The shared trigger instance API under `/api/orgs/:orgId/addons/:addonId/triggers` is used for creation and management. `OrgAccessGuard` covers reads; every mutation also requires `AddonOrgAdminGuard` (`org.update`).

| Method | Path | Body / query | Response |
| --- | --- | --- | --- |
| `GET` | `/orgs/:orgId/addons/:addonId/triggers` | `archived=1\|true` optional | `{ items: TriggerInstanceView[] }`; each view has `instanceId`, `addonId`, `triggerId`, `label`, `config`, `instructions`, `target?`, `status` (`active`,`paused`,`archived`), `once`, `archivedAt`, `warnings[]`, timestamps. |
| `POST` | `/orgs/:orgId/addons/:addonId/triggers` | `TriggerInstanceUpsertBody`: `triggerId`, `label`, `config` (default `{}`), `instructions` (default `""`), `target?`, `enabled` (default true), `once` (default false) | `TriggerInstanceView`. |
| `PATCH` | `/orgs/:orgId/addons/:addonId/triggers/:tid` | Any of `label`, `config`, `instructions`, `target`, `enabled`, `once` | `TriggerInstanceView`. |
| `DELETE` | `/orgs/:orgId/addons/:addonId/triggers/:tid` | None | Removes the instance. |
| `POST` | `/orgs/:orgId/addons/:addonId/triggers/:tid/archive` | None | Archives the instance. |
| `POST` | `/orgs/:orgId/addons/:addonId/triggers/:tid/restore` | None | Restores an archived instance. |
| `POST` | `/orgs/:orgId/addons/:addonId/triggers/:tid/enable` | None | Enables the trigger. |
| `POST` | `/orgs/:orgId/addons/:addonId/triggers/:tid/disable` | None | Pauses the trigger. |
| `GET` | `/orgs/:orgId/addons/:addonId/triggers/:tid/fires?limit=` | `limit` 1..100 default 20 | `{ items: TriggerFireLogEntry[] }` (`instanceId`, `runKey`, `outcome`, `reason`, `runId`, `title`, `summary`, `firedAt`; `title`/`summary` are null for legacy rows). |
| `GET` | `/orgs/:orgId/addons/:addonId/triggers/:tid/script-runs?limit=` | `limit` 1..100 default 20 (admin guard) | `TriggerScriptRunList`. |
| `POST` | `/orgs/:orgId/addons/:addonId/triggers/:tid/scripts/test` | `TriggerScriptTestRequest` (admin guard) | Script test result. |

For a cron schedule, `POST /orgs/:orgId/addons/harnesys.scheduler/triggers` uses `triggerId: "scheduler.cron"` and `config` with:

```json
{
  "cron": "0 9 * * 1-5",
  "miss_policy": "catch-up"
}
```

The cron field must contain 5 or 6 fields and evaluate to a future date in the org timezone; `miss_policy` is `catch-up` (default), `skip`, or `escalate`. Targets are the trigger target union: a thread target (`{ kind: "thread", threadId, agentId, modeId?, workspace?, scripts? }`), a script target (`{ kind: "script", workspace, scripts: { agent: "never", acknowledged: true, pre: {...}, ... } }`), a notify target (`{ kind: "notify", channel, recipient, scripts? }`), or a workflow target (`{ kind: "workflow", workflowId, args? }`). Scripts require `scripts.acknowledged: true`; script targets require a non-inherit workspace and `scripts.agent: "never"`.

The add-on also exposes member-readable routes through the add-on route proxy at `/orgs/:orgId/addons/harnesys.scheduler/r/schedules` (`GET`, role member), returning the schedule table rows (`instanceId`, `name`, `cron`, `status`, `nextRunAt`, `lastFiredAt`, `error`, optional `threadId`). The `tick` job runs every 60 seconds (timeout 55s, catch-up none); missed runs emit `harnesys.scheduler:schedules:missed` and `escalate` opens an approval inbox item for a thread/agent target. Job listing and control use the add-on jobs endpoints: `GET /orgs/:orgId/addons/:addonId/jobs`, `PATCH .../:jobId` (`{ enabled }`), and `POST .../:jobId/run`.

**Automation catalog**

`AutomationsController` is guarded by `OrgAccessGuard`:

| Method | Path | Query / response |
| --- | --- | --- |
| `GET` | `/orgs/:orgId/automations` | Optional `archived=1\|true` includes archived items. Returns `{ items: AutomationItem[] }`; Scheduler trigger instances appear with `kind: "scheduler.cron"`, `integrationId: "harnesys.scheduler"`, and target metadata (`targetKind`, `threadId`, `targetAgentId`, `channel`). |
| `GET` | `/orgs/:orgId/automations/kinds` | Returns `{ items: AutomationKind[] }`: trigger kinds contributed by integrations/add-ons (`kind`, `integrationId`, `source`, `label`, `description`, `icon`, `color`, `requiresConnection`, `connected`). |

See [Schedules](/automation/schedules/) for UI configuration.

## Webhooks

The Webhook add-on (`harnesys.webhook`, trigger kind `webhook.http`) creates one trigger instance per webhook. Configure it through `/orgs/:orgId/addons/harnesys.webhook/triggers` with `triggerId: "webhook.http"` and `config`:

| Config key | Values and default |
| --- | --- |
| `auth` | `none` (default), `hmac`, or `apiKey`. |
| `signatureHeader` | Default `x-hub-signature-256`; used for HMAC. |
| `signatureAlgo` | `sha256` (default), `sha1`, or `sha512`. |
| `signatureEncoding` | `hex` (default) or `base64`. |
| `keyHeader` | Default `x-harnesys-key`; used for API key auth. |
| `payload` | `textPath` (dot path into JSON), `textTemplate` (uses `{{text}}` and `{{payload}}`), `detail` fallback text, `maxTextKb` (default 8), `samplePayload`. |
| `noise` | `dedupeWindowSec` (default 0), `throttleSec` (default 0), `honorIdempotencyKey` (default true), `allowGet` (default false). |
| `response` | `respondMode` `default` (202) or `custom`, with `responseStatus` (default 200) and `responseBody` JSON/text. |

**Public hook endpoint**

`POST /api/addons/public/:orgId/harnesys.webhook/r/:token` (and `GET` when `allowGet` is true) is public and bypasses the session guard through `AddonPublicRoutesController`. It requires the add-on to be enabled for the org and `routes.public` granted; the host applies a token-bucket limit of 20 requests/second with burst 40 per `orgId:addonId`, then caps the body at 512 KiB. The token is 24 lowercase hex characters. Responses:

| Situation | Status and body |
| --- | --- |
| Fire accepted (default response) | `202 { "status": "fired", "runId": ... }` or custom status/body. |
| Trigger paused or suppressed | `202 { "status": "paused" }`. |
| Thread busy/queued | `202 { "status": "queued-behind-active-run" }`. |
| Script-only or script running | `202 { "status": "script-only" \| "script-running" }`. |
| Notification target | `202 { "status": "notified" }`. |
| Deduped/replayed | `200 { "status": "<stored outcome>" }`. |
| Throttled | `429 { "error": "throttled" }`. |
| HMAC/API-key rejection | `401 { "error": "invalid_signature" }` or `403 { "error": "invalid_key" }`; missing secret `500 { "error": "webhook secret missing" }`. |
| Unknown token | `404 { "error": "webhook not found" }`. |
| GET disabled | `405 { "error": "method not allowed" }`. |

**Add-on routes** through `/orgs/:orgId/addons/harnesys.webhook/r/...` (`AddonRoutesController` requires `OrgAccessGuard`; its route-role check treats principals with `org.update` as admin and other org members as member):

| Method | Subpath | Response |
| --- | --- | --- |
| `GET` | `/instances` | `{ rows }` of webhooks with id/token, endpoint URL, auth label, status, last fired/fire count, last error. |
| `GET` | `/deliveries?limit=` | `{ rows }` of recent deliveries; `limit` clamped 1..200, default 40. |
| `POST` | `/rotate-url/:token` (admin) | Rotates the public token; old URL stops working. |
| `POST` | `/rotate-secret/:token` (admin) | Rotates the HMAC/API key secret; returned once in a toast message. |
| `POST` | `/test/:token` (admin) | Runs a test delivery using `samplePayload` without an external request. |

The catalog also reports Webhook instances as `AutomationItem`s with `kind: "webhook.http"`, `integrationId: "harnesys.webhook"`, and `targetKind` from the target. Core app webhooks (OAuth apps/accounts) are separate public routes at `/api/apps/hook/:orgId/apps/:appId` and `/api/apps/hook/:orgId/accounts/:accountId` for all standard HTTP methods; see [Apps](/integrations/apps/) and [Integrations API](/api/rest/integrations/).

## Feeds

Base: `/api/orgs/:orgId/feeds` (`FeedsController`, `OrgAccessGuard` + `DeskReadGuard`). Write permissions are evaluated from capabilities: `desk.write` allows writing personal feeds and entries; `org.update` allows managing shared/org feeds (`canWrite`, `canManageShared`).

| Method | Path | Body / query | Response |
| --- | --- | --- | --- |
| `GET` | `/catalog` | None | `FeedCatalogResponse`: `{ categories[], events[], templates[] }`. |
| `GET` | `/` | `includeArchived=true\|false` | `{ items: Feed[] }` visible to the caller, with `canEdit`, `canDelete`, `subscribed`, `unreadCount`, `lastEntryAt`. |
| `PUT` | `/preferences` | `UpdateFeedPreferencesBody`: `orderedFeedIds?[]`, `hiddenFeedIds?[]` (each max 500 strings) | `{ items: Feed[] }`. |
| `POST` | `/` | `CreateFeedBody`: `name` (max 80), `description` (max 500, default `""`), `icon` (max 60, default `"rss"`), `color?`, `visibility` (`personal` or `org`), `rules` default `{}` | `201 Feed`. |
| `GET` | `/:feedId` | None | `Feed`. |
| `PATCH` | `/:feedId` | `UpdateFeedBody`: any of `name`, `description`, `icon`, `color`, `rules`; at least one field | `Feed`. |
| `PATCH` | `/:feedId/archive` | None | `Feed`. |
| `PATCH` | `/:feedId/unarchive` | None | `Feed`. |
| `DELETE` | `/:feedId` | None | `204`. |
| `GET` | `/:feedId/entries` | `limit` 1..100 default 30, `cursor?` | `{ items: FeedEntry[], nextCursor: string \| null }`. |
| `POST` | `/:feedId/entries` | `CreateFeedEntryBody`: `title` (max 200), `body` default `""` (max 100,000), `blocks` max 100 (default `[]`), `severity?` (`info`,`success`,`warning`,`error`), `tags` max 30 (default `[]`) | `201 FeedEntry`. |
| `POST` | `/:feedId/read` | `{ entryId? }` | `{ unreadCount }`. |
| `POST` | `/entries/:entryId/attachments` | `multipart/form-data` with `file` | `201 FeedAttachment`; missing file returns validation error `file required`; max 20 MiB. |
| `GET` | `/entries/:entryId/attachments/:attachmentId` | None | Bytes; images inline, other files attachment. |
| `DELETE` | `/entries/:entryId/attachments/:attachmentId` | None | `204`. |

Feed `rules` contain `include` and `exclude` matchers with arrays `eventTypes`, `categories`, `severities`, `sourceIds`, `boardIds`, `workflowIds`, `agentIds`, `actorIds`, and `tags` (max 100 values per list). Feed entries carry `facets`, `refs`, `actorId`/`actorKind`/`actorLabel`, `occurredAt`, and typed `blocks` (`markdown`, `status`, `fields`, `metrics`, `link`, `code`, `checklist`, `attachments`, `divider`). Feed changes publish the `feeds-changed` SSE topic with reasons `feed-created`, `feed-updated`, `feed-deleted`, `entry-created`, `entry-updated`, and `read-state-changed`. See [Feeds](/automation/feeds/).

## Workflows

Workflow definitions live under `/api/orgs/:orgId/workflows` (`WorkflowsController`, `OrgAccessGuard` + `DeskReadGuard`; writes add `DeskWriteGuard`). Runs, human tasks, and artifacts use sibling controllers.

### Definitions, templates, validation

| Method | Path | Body / query | Response |
| --- | --- | --- | --- |
| `GET` | `/templates` | `query?`, `tag?` | `{ items: WorkflowTemplate[] }` (bundled and org templates). |
| `POST` | `/templates` | `CreateWorkflowTemplateBody`: `name`, `description?`, `tags?`, `spec` | `201 { template }`. |
| `POST` | `/templates/:templateId/instantiate` | `InstantiateWorkflowTemplateBody`: optional `name`, `slug`, `description`, `tags`, `specOverride` | `201 { definition }`. |
| `POST` | `/validate` | `{ spec, workflowId? }` | `200 { valid, issues[] }`; issues include `path`, `code`, `message`, `severity`, optional `nodeId`/`action`; `workflowId` enables self/cycle checks. |
| `POST` | `/preflight` | `WorkflowPreflightBody`: `workflowId?`, `versionId?`, `spec?`, `inputs` default `{}`, `origin?`; at least one of spec/workflowId/versionId | `WorkflowPreflightResponse`: phases, step/agent-call/cost estimates, agents, scripts, warnings, limits, `confirmationRequired`. |
| `POST` | `/import` | `ImportWorkflowBody`: `{ document, name?, slug?, agentMapping?, overwrite? }` | `201 { definition, idMapping? }`. |
| `GET` | `/` | `query?`, `tag?`, `status?` (`draft`,`active`,`archived`), `includeArchived=true\|false` | `{ items: WorkflowDefinition[] }`. |
| `POST` | `/` | `CreateWorkflowBody`: `name` (max 160), `slug?`, `description?`, `tags?`, `spec` | `201 { definition }`. |
| `GET` | `/:workflowId` | None | `{ definition }`. |
| `PATCH` | `/:workflowId` | At least one of `name`, `description`, `tags`, `spec` | `{ definition }`. |
| `GET` | `/:workflowId/versions` | None | `{ items: WorkflowVersion[] }`. |
| `GET` | `/:workflowId/versions/:versionId` | None | `{ version }`. |
| `POST` | `/:workflowId/publish` | `PublishWorkflowBody`: optional `spec`, `changeNote` | `200 { definition, version }`. |
| `GET` | `/:workflowId/export` | None | `WorkflowExportDocument`: `{ format: "harnesys.workflow", version: 1, exportedAt, definition, versions, dependencies[] }`. |
| `PATCH` | `/:workflowId/archive` | None | `ArchiveWorkflowResponse`: `{ definition, activeRunIds[] }`. |
| `PATCH` | `/:workflowId/unarchive` | None | `ArchiveWorkflowResponse`. |
| `DELETE` | `/:workflowId` | None | `204`. |

`WorkflowSpecSchema` validates the graph spec (schemaVersion 1). Validation issues use `WorkflowNodeIdSchema` node ids; preflight returns `confirmationRequired` which callers must satisfy with `confirm: true` when starting a run. Definition errors are `ENTITY_NOT_FOUND` (`WorkflowNotFound`, `WorkflowVersionNotFound`, `WorkflowTemplateNotFound`), `CONFLICT` (`WorkflowConflict`), and `VALIDATION_ERROR` (`WorkflowValidation`).

### Runs

Base: `/api/orgs/:orgId/workflow-runs` (`WorkflowRunsController`, `OrgAccessGuard` + `DeskReadGuard`; write actions `DeskWriteGuard`).

| Method | Path | Body / query | Response |
| --- | --- | --- | --- |
| `POST` | `/` | `StartWorkflowRunBody`: `workflowId`, optional `versionId`, `inputs` default `{}`, `origin?`, `originRef?`, `idempotencyKey?`, `budget?`, `confirm?` | `201 { run }`. Without confirmation when required, returns `409 confirmation_required`; policy denial returns `403 policy_denied`. |
| `GET` | `/` | `workflowId?`, `status?`, `origin?`, `rootOnly=true\|false`, `includeArchived=true\|false`, `limit` default 50 max 100, `cursor?` | `{ items: WorkflowRun[], nextCursor? }`. |
| `GET` | `/:runId` | None | `{ run, steps[], failedSteps?, humanTasks[], amendments[], artifacts[] }`. |
| `GET` | `/:runId/events` | `fromSeq?`, `follow=true\|false`; SSE | `workflow-run` frames (`snapshot`, `event`, `resync`, `settled`). |
| `POST` | `/:runId/control` | `ControlWorkflowRunBody`: `action` (`pause`,`resume`,`stop`,`cancel`,`soft-stop`), optional `reason` | `200 { run }`. |
| `PATCH` | `/:runId/archive` | None | `200 { run }`. |
| `PATCH` | `/:runId/unarchive` | None | `200 { run }`. |
| `POST` | `/:runId/retry` | `RetryWorkflowRunBody`: optional `stepPathKey`, `input`, `idempotencyKey`, `reason` | `200 { run }`. |
| `POST` | `/:runId/steps/:pathKey/retry` | `RetryWorkflowStepBody`: optional `input`, `idempotencyKey`, `restart`, `reason` | `200 { step, run }`; `pathKey` is URI-decoded. |
| `GET` | `/:runId/steps/:pathKey/attempts/:attempt/execution` | `attempt` positive integer | `GetWorkflowAgentStepExecutionResponse`: agent profile/tools/permissions, usage, transcript, LLM and tool calls. |
| `GET` | `/:runId/steps/:pathKey/attempts/:attempt/llm-execution` | `attempt` positive integer | `GetWorkflowLlmStepExecutionResponse`: prompt, model, usage, calls, tool calls. |
| `GET` | `/:runId/amendments` | None | `{ items: WorkflowAmendment[] }`. |
| `POST` | `/:runId/amendments` | `CreateWorkflowAmendmentBody`: `baseVersionId`, `previousAmendmentId?`, `derivedSpec`, `patch` default `[]`, `reason?` | `201 { amendment }`. |
| `POST` | `/:runId/amendments/:amendmentId/save-as-version` | `{ changeNote? }` | `SaveAmendmentAsVersionResponse` (`versionId`, optional `versionNumber`, `definition`, `version`, `versions`). |

Run control and mutation errors include `WORKFLOW_RUN_ILLEGAL_STATE` 409, `WORKFLOW_AMENDMENT_CONFLICT` 409, `confirmation_required` 409, and `policy_denied` 403. Run lifecycle events also publish `workflow-runs` and `workflows` frames on the events watch stream. See [Workflows](/automation/workflows/) and [Workspace workflows](/workspace/workflows/).

### Human tasks and artifacts

| Method | Path | Body / query | Response |
| --- | --- | --- | --- |
| `GET` | `/orgs/:orgId/workflow-human-tasks` | `status?` (`pending`,`answered`,`expired`,`cancelled`), `runId?`, `workflowId?`, `limit` 1..100 default 50 | `{ items: WorkflowHumanTask[] }`; `WorkflowHumanTasksController` uses `OrgAccessGuard` + `DeskReadGuard`. |
| `POST` | `/orgs/:orgId/workflow-human-tasks/:taskId/respond` | `RespondWorkflowHumanTaskBody`: `{ response, idempotencyKey? }` where `response` is `{ kind: "approval", decision: "approved" \| "denied", note? }`, `{ kind: "form", values }`, or `{ kind: "question", answer }` | `200 { task }`; `DeskWriteGuard` + use-case permission check. |
| `GET` | `/orgs/:orgId/workflow-artifacts/:artifactId/content` | None | Raw artifact bytes with stored `Content-Type`, inline disposition, and `Cache-Control: private, no-store`; reading is audited as `workflow_artifact_read`. Guarded by `OrgAccessGuard` + `DeskReadGuard`. |

The artifact path segment is the shared constant `WORKFLOW_ARTIFACTS_PATH_SEGMENT` (`workflow-artifacts`) from `@harnesys/contracts`; `workflowArtifactContentPath(orgId, artifactId)` builds the full path for clients. Missing artifacts return `ENTITY_NOT_FOUND` (`WorkflowArtifactNotFoundException`).
