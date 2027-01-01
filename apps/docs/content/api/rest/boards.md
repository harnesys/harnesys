---
title: "Boards, issues, and dispatch API"
order: 7
description: "Issue board, status, rule, issue, attachment, assignment, dispatch, and escalation endpoints."
---

# Boards, issues, and dispatch API

Boards, issues, labels, assignments, and issue commands are mounted under `/api/orgs/:orgId`. `BoardsController`, `IssuesController`, `LabelsController`, `IssueAssignmentsController`, `IssueDispatchController`, and `IssueEscalationsController` use `OrgAccessGuard` + `DeskReadGuard`; mutating routes add `DeskWriteGuard`. `EscalationPoliciesController` and `EscalationEventsController` have only the global session guard and pass the principal into their use cases, which check `org.update` for policy mutations and `desk.read` for listing; see the tables below for the endpoint contract. Feature behaviour lives in [Boards](/work/boards/), [Issues](/work/issues/), [Rules](/work/rules/), [Flow](/work/flow/), and [Dispatch](/work/dispatch/).

## Boards

Base: `/api/orgs/:orgId/boards` (`BoardsController`).

| Method | Path | Body / query | Response |
| --- | --- | --- | --- |
| `GET` | `/` | `includeArchived=true\|false` | `{ items: IssueBoardPublic[] }`. |
| `POST` | `/` | `CreateIssueBoardBody`: `name`, optional `description`, `color`, `icon`, `template` (`dev`,`simple`,`crm`,`blank`), `statuses` (min 2), `departmentId`, `maxRunsPerStatus`, `maxConcurrentRuns` | `201 { board: IssueBoardPublic }`. Requires either `template` or `statuses`, not both (`provide either template or statuses`). |
| `POST` | `/import` | `ImportIssueBoardBody`: `{ board, workflows?, name?, mapping }` | `201 { board }`; imports a `BoardTransferDocument` board with workflow snapshots and id mapping. |
| `GET` | `/:boardId` | None | `{ board: IssueBoardPublic }`. |
| `GET` | `/:boardId/export` | None | `BoardTransferDocument`. |
| `GET` | `/:boardId/flow` | None | `BoardFlow` projected from the board by `projectBoardFlow`: status nodes, outcome coverage, settle/script/workflow edges, and flow warnings. |
| `PATCH` | `/:boardId` | `UpdateIssueBoardBody`: optional `name`, `description`, `color`, `icon`, `departmentId` nullable, `maxRunsPerStatus`, `maxConcurrentRuns` nullable | `{ board }`. |
| `POST` | `/:boardId/statuses` | `BoardStatusInput` (partial board status: `key`, `label`, `category` `backlog`/`started`/`finished`/`cancelled`, `order`, `color?`, `isEntry`, `maxRunsPerStatus?`, `maxConcurrentRuns?`) | `201 { board }`. |
| `PUT` | `/:boardId/statuses/order` | `{ order: string[] }` | `{ board }`; reorders statuses by key. |
| `PATCH` | `/:boardId/statuses/:statusKey` | `BoardStatusInput` | `{ board }`. |
| `DELETE` | `/:boardId/statuses/:statusKey` | None | `{ board }`; a non-empty status returns `409 STATUS_NOT_EMPTY`. |
| `POST` | `/:boardId/rules` | `BoardRuleInput`: `name?`, `trigger`, `conditions[]`, `guards[]`, `actions[]` (min 1), `position`, `enabled` | `201 { board }`; creates a rule. |
| `PUT` | `/:boardId/rules/order` | `{ order: ruleId[] }` | `{ board }`; reorders rules. |
| `POST` | `/:boardId/rules/preview` | `PreviewBoardRulesBody`: `issueId`, optional `statusKey`, `assigneeActorId`, `assigneeAgentId`, `outcome`, `verdict`, `workflowOutcome`, `workflowVerdict`, `workflowStep` | `{ preview: BoardRulePreview }`; read-like POST with no write guard, returns assignee, profile, statuses, labels, notifications, stop/dispatch previews, scripts, and workflows. |
| `PATCH` | `/:boardId/rules/:ruleId` | `BoardRuleInput` | `{ board }`. |
| `DELETE` | `/:boardId/rules/:ruleId` | None | `{ board }`. |
| `PATCH` | `/:boardId/archive` | None | `{ board }`. |
| `PATCH` | `/:boardId/unarchive` | None | `{ board }`. |
| `DELETE` | `/:boardId` | None | `204`. |

Rule triggers are `issue_created`, `status_entered`, `run_settled`, `script_settled`, and `workflow_settled` (with optional filters such as outcomes, verdicts, script step, and workflow outcome). Conditions cover labels (`has_label`, `has_not_label`), priority, type, open blockers, assignee kind, and attempts. Actions cover assign, set status, notify, add/remove label, unassign, stop, wake agent, redispatch, run script, and run workflow. Validation errors return `BOARD_VALIDATION` (with `details.issues`), `RULE_VALIDATION`, `UNKNOWN_BOARD_STATUS`, or `BOARD_IMPORT_VALIDATION`. Unknown boards return `404 ENTITY_NOT_FOUND` (`IssueBoardNotFoundException`).

## Issues

Base: `/api/orgs/:orgId/issues` (`IssuesController`).

| Method | Path | Body / query | Response |
| --- | --- | --- | --- |
| `GET` | `/` | `boardId?`, `includeArchived=true\|false`, `assigneeActorId?`, `assigneeKind?` (`user`,`agent`,`none`) | `{ items: IssueListItem[] }` (issue plus `attachmentCount`, `commentCount`, optional `dependencies`). |
| `POST` | `/` | `CreateIssueBody` | `201 { issue, created, fireSuppressed? }`. |
| `POST` | `/:issueId/commit` | `CommitIssueBody`: `{ statusKey? }` | `{ issue, created, fireSuppressed? }`; applies rules to an issue created with `deferRules: true` and optionally moves it to `statusKey`. |
| `GET` | `/:issueId?statusKey=` | Optional `statusKey` preview context | `GetIssueResponse`: `issue`, `comments`, `subtasks`, `dependencies`, `dependents`, `attachments`, `rules`, `execution`, `worktree`, `placement`, `launchPreview`, optional `escalation`, `lastEscalation`, `scriptRuns`, `workflowRuns`. |
| `GET` | `/:issueId/route` | None | `IssueRouteResponse`: `issueId`, ordered `entries[]` (`statusKey`, `runId`, `agentId`, `ruleId`, `outcome`, `stopReason`, `enteredAt`, `settledAt`, `costUsd`), and `totals: { runs, costUsd }`. `costUsd` is visible only to callers with `org.update`; otherwise `null`. |
| `PATCH` | `/:issueId` | `UpdateIssueBody` | `{ issue }`. |
| `PATCH` | `/:issueId/status` | `UpdateIssueStatusBody`: `{ statusKey, assigneeActorId?, assigneeAgentId? }` | `{ issue }` with optional `fireSuppressed` and `ruleTrace` (`matchedRuleIds`, `skippedRules`). |
| `PATCH` | `/:issueId/archive` | None | `{ issue }`. |
| `PATCH` | `/:issueId/unarchive` | None | `{ issue }`. |
| `POST` | `/:issueId/nudge` | None | `IssueNudgeResponse`: `{ issue, outcome, retryAt, message }`; outcomes `fired`, `queued`, `thread-busy`, `waiting`, `failed`. Only agent-assigned issues can be nudged (`409 CONFLICT` for human-assigned). |
| `POST` | `/:issueId/workflow-runs` | `StartIssueWorkflowRunBody`: `{ workflowId, versionId?, inputs?, idempotencyKey?, budget?, comment?: "always" \| "on_failure" \| "never", confirm? }` | `201 { run: WorkflowRun }`. |
| `POST` | `/:issueId/worktree` | `CreateIssueWorktreeBody`: `{ baseBranch?, branch?, createBranch? }` | `201 RepositoryWorktree`. |
| `DELETE` | `/:issueId` | None | `204`. |
| `GET` | `/:issueId/comments` | None | `{ items: IssueCommentPublic[] }`. |
| `POST` | `/:issueId/comments` | `{ body }` (trimmed, min 1) | `201 { items: IssueCommentPublic[] }`. |
| `POST` | `/:issueId/dependencies` | `{ dependsOnIssueId, type? }` (`type`: `blocks` default, `relates`, `duplicate`) | `201 { ok: true }`; a `blocks` cycle returns `422 BUSINESS_RULE_VIOLATION` with `details.code: "DEPENDENCY_CYCLE"`. |
| `DELETE` | `/:issueId/dependencies/:dependsOnIssueId` | None | `204`. |
| `GET` | `/:issueId/attachments` | None | `{ items: IssueAttachmentPublic[] }`. |
| `POST` | `/:issueId/attachments` | `multipart/form-data` with `file` | `201 IssueAttachmentPublic`; empty/missing file returns validation error `file required`; files over 20 MiB are rejected. |
| `POST` | `/:issueId/attachments/source` | `AddIssueSourceAttachmentBody`: `{ sourceId, sourcePath, name? }`, `{ sourceRoot, filePath, name? }`, or `{ filePath, name? }` (run-root snapshot; needs a thread-bound run context) | `201 IssueAttachmentPublic`. |
| `GET` | `/:issueId/attachments/:attachmentId` | None | Attachment bytes with stored media type and inline/attachment disposition. |
| `DELETE` | `/:issueId/attachments/:attachmentId` | None | `204`. |

`CreateIssueBody` fields: `boardId`, `title`, optional `description`, `statusKey` (must exist on the board or returns `400 UNKNOWN_BOARD_STATUS`), `priority` (integer 1..4), `type` (`initiative`, `epic`, `story`, `task`, `bug`, `research`, `feature`, `improvement`, `review`), `labels` (label UUIDs), `assigneeActorId` and/or `assigneeAgentId` (nullable), `parentIssueId`, `startDate`/`dueDate`, `dependencies[]` (`dependsOnIssueId`, optional `type`), `sourceId`, `workspaceSubpath`, `branch`, `worktreeOnStatus`, `clientKey` (max 128), and `deferRules`. A duplicate `clientKey` on the same board returns the existing issue with `created: false` and no side effects. When `deferRules` is true, no rules fire on create and the response has no `fireSuppressed`; call `/commit` later to apply rules. Otherwise the rules fire immediately and the response carries `created: true` plus `fireSuppressed` when blockers prevent dispatch.

Issue labels use `GET /api/orgs/:orgId/labels`, `POST` `201 { items, label }`, `PATCH /:labelId` `{ items }`, and `DELETE /:labelId` `204`; label `title` is trimmed non-empty and `color` is a hex color (`#rrggbb`); label routes use `OrgAccessGuard` + `DeskReadGuard` with `DeskWriteGuard` on writes.

Issue errors include `ENTITY_NOT_FOUND` (`IssueNotFound`, `IssueBoardNotFound`, `IssueLabelNotFound`, `IssueAttachmentNotFound`), `CONFLICT` for invalid transitions, archived issue or board, active execution, active run, or wrong verdict timing, `ISSUE_HANDOFF_BLOCKED`, and `ASSIGNMENT_TARGET_UNRESOLVED` 422. A duplicate `clientKey` on create is not an error: the existing issue is returned with `created: false`.

## Labels

| Method | Path | Body | Response |
| --- | --- | --- | --- |
| `GET` | `/orgs/:orgId/labels` | None | `{ items: IssueLabelPublic[] }`. |
| `POST` | `/orgs/:orgId/labels` | `{ title, color? }` | `201 { items: IssueLabelPublic[], label: IssueLabelPublic }`. |
| `PATCH` | `/orgs/:orgId/labels/:labelId` | `{ title?, color? }` | `{ items: IssueLabelPublic[] }`. |
| `DELETE` | `/orgs/:orgId/labels/:labelId` | None | `204`. |

Labels are org-wide; deleting a label removes the relation from issues. See [Issues](/work/issues/) and [Boards](/work/boards/).

## Assignments

Base: `/api/orgs/:orgId/issues` (`IssueAssignmentsController`).

| Method | Path | Body | Response |
| --- | --- | --- | --- |
| `POST` | `/:issueId/assign` | `AssignIssueBody`: `{ target, note?, stopActiveRun? }` where `target` is `{ kind: "actor", actorId }`, `{ kind: "department-lead", departmentId }`, or `{ kind: "assignee-department-lead" }` | `{ issue }`. |
| `POST` | `/:issueId/unassign` | `UnassignIssueBody`: `{ note?, stopActiveRun? }` | `200 { issue }`. |
| `GET` | `/:issueId/assignments` | None | `{ items: IssueAssignmentPublic[] }` with `from`, `to`, `by`, `reason` (`manual`, `create`, `rule`, `escalation`, `departure`), `ruleId`, `escalationEventId`, `note`, `createdAt`. |

Assignment use cases check `desk.write` for assign/unassign and `desk.read` for listing. If an issue already has an active run, assignment requires `stopActiveRun: true` (otherwise `409 CONFLICT`); an unresolved target returns `422 ASSIGNMENT_TARGET_UNRESOLVED`. Human assignees make nudge/redispatch invalid (`409 CONFLICT`). Assignment history is the audit source for rules, escalations, and departures. See [Dispatch](/work/dispatch/).

## Dispatch

| Method | Path | Body | Response |
| --- | --- | --- | --- |
| `POST` | `/orgs/:orgId/issues/:issueId/redispatch` | `RedispatchIssueBody`: `{ agentId? }` | `RedispatchIssueResponse`: `{ issue, outcome, retryAt, message }`; outcomes `fired`, `queued`, `thread-busy`, `waiting`, `failed`; re-evaluates dispatch rules for the issue, optionally forcing an agent id. |

`POST /orgs/:orgId/issues/:issueId/nudge` (on the issues controller) attempts to start an agent run for the current assignee and returns an `IssueNudgeResponse` outcome rather than a run object; `redispatch` reports a `RedispatchIssueResponse` outcome the same way. Both routes are `DeskWriteGuard` + use-case `desk.write`. Dispatch state is exposed on `IssuePublic.dispatch`, `IssuePublic.fireTrail[]`, `IssuePublic.lastRun`, `IssuePublic.reason`, and `IssuePublic.next` (`onSettle`, `onStatusEntry`, `watchdog`, `cap`, `reason`); the `GET /issues/:issueId?statusKey=` response includes `placement` diagnosis and `launchPreview` for the current or requested status. See [Dispatch](/work/dispatch/) and [Rules](/work/rules/).

## Escalations

**Escalation policies** (`EscalationPoliciesController` at `/api/orgs/:orgId/escalation-policies`):

| Method | Path | Body / query | Response |
| --- | --- | --- | --- |
| `GET` | `/` | None | `{ items: EscalationPolicyPublic[] }` (requires `desk.read`). |
| `GET` | `/:policyId/preview?issueId=` | Optional issue id | `EscalationPolicyPreviewResponse`: `{ policy, subject, steps[] }` where each step has `{ step, targets, status: "resolved" \| "unresolved" \| "subject-required", reason }`. |
| `POST` | `/` | `CreateEscalationPolicyBody`: `name`, optional `departmentId`, `boardId`, `statuses` (unique, min 1), required `event`, `enabled` default true, `steps` (1..10) | `201 EscalationPolicyPublic`. Requires `org.update`. |
| `PATCH` | `/:policyId` | `UpdateEscalationPolicyBody` (strict): optional `name`, `statuses`, `enabled`, `steps` | `EscalationPolicyPublic`. |
| `DELETE` | `/:policyId` | None | `204`. |

Policy events are `issue.unassigned`, `issue.stalled`, `issue.overdue`, `approval.pending`, and `issue.status_aged`. Steps contain `afterMinutes`, `target` (`subject-lead`, `assignee`, `assignee-department-lead`, `department-lead`, `lead-chain`, `org-role` owner/admin, `department-members`, `actor`), and `action` (`notify`, `assign`, `set_status` with `statusKey`). Policy APIs require `org.update` for create/update/delete and `desk.read` for list/preview.

**Escalation events** (`EscalationEventsController` at `/api/orgs/:orgId/escalation-events`): `GET /?subjectKind=issue|approval&subjectId=&limit=` returns `{ items: EscalationEventPublic[] }`; both `subjectKind` and `subjectId` are required, and `limit` defaults to 100 (1..200). Events expose policy/step identity, subject, anchor time, state (`claimed`,`done`,`skipped`,`failed`), attempts, action kind, target actor, detail/error, and timestamps.

**Manual escalation** (`IssueEscalationsController`): `POST /orgs/:orgId/issues/:issueId/escalate` with `EscalateIssueBody` (`confirm` default false, optional `advance`, optional `event`) returns `EscalateIssueResponse`. It is guarded by `DeskWriteGuard` and use-case `desk.write`. Errors include `ESCALATION_INVALID_STEP` 422, `ESCALATION_NO_PENDING_STEP` 409, `ESCALATION_TARGET_UNRESOLVED` 422, `ESCALATION_STEP_IN_FLIGHT` 409, `ESCALATION_STATUS_AGED_INVALID` 422, and `ESCALATION_STATUS_SET_OVERLAP` 422; an unknown policy returns `404 ENTITY_NOT_FOUND`.
