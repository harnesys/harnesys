# Org Admin — Escalation Policy and Audit

Reference for the `org-admin` escalation policy tool, schema, defaults and audit history. Load when creating/editing/disabling/deleting/previewing an escalation policy or status SLA, or when reading escalation audit history.

All ids come from `org_directory` (`action:"directory"` or `action:"unit"`), `org_member` (`action:"list"`), `issue_board_list` or the parent record's read-back.

`org_escalation_policy` takes `action` (`list | create | update | delete | preview | events`); every call also requires `action`. Each action keeps its own inputs and validation:

| Action | Inputs (required first) | Read-back, confirmation and errors |
|---|---|---|
| `org_escalation_policy` `action:"list"` | none | Read-only. Lists org and unit policies with `id`, `name`, `event`, `departmentId`, `enabled`, `effectiveFrom` and full `steps`. Reading also claims the seed-once marker and creates missing defaults. |
| `org_escalation_policy` `action:"create"` | `name`, `event`, `steps` (1–10); optional `departmentId` (`null` = org), `enabled`; `issue.status_aged` also takes `statuses` (one or more status keys, no duplicates) | Creates one policy for one event in one scope. A second policy for the same event and scope is refused; edit the existing one. `effectiveFrom` is set to now. An overlapping `issue.status_aged` status set is refused with the conflicting policy id. |
| `org_escalation_policy` `action:"update"` | `policyId`; optional `name`, `enabled`, `steps`; `issue.status_aged` also takes `statuses` | Edits the policy; `departmentId` and `event` are immutable. A step edit or `enabled: true` resets `effectiveFrom` to now, so old subjects are never backfilled. `enabled: false` pauses without deleting. An overlapping status set is refused. |
| `org_escalation_policy` `action:"delete"` | `policyId`, `confirm=true` | Destructive. Deletes the policy and its steps; prior escalation events are retained with policy/step snapshots, so only future subjects lose the policy. A deleted default is not recreated; the org loses that fallback until a new policy is created. Prefer `enabled: false` when the owner wants an org fallback later. |
| `org_escalation_policy` `action:"preview"` | `policyId`; optional `issueId` | Read-only. Resolves every step's target against the current org and returns `{step, targets, status, reason}` plus `subject`. `status` is `resolved`, `unresolved` or `subject-required`: `assignee`, `assignee-department-lead`, `subject-lead` and unit-less `lead-chain` need a real issue. Omit `issueId` to see static targets and which steps need a subject; pass it to resolve those steps against that issue's board, assignee and owning unit. `approval.pending` policies reject `issueId`. Use before enabling a policy; unresolved targets are reported, not hidden. |
| `org_escalation_policy` `action:"events"` | `subjectKind` (`issue`/`approval`), `subjectId`; optional `limit` (1–200, default 100) | Read-only history, newest first: policy, step, anchor, state (`claimed`/`done`/`skipped`/`failed`), target actor, detail and error. This is the audit trail for what actually fired. |

Errors are actionable and name the fix: unknown unit, departed/inactive actor, second policy in a scope, cycle or depth, last owner, unresolved target. Do not retry an unchanged call; correct the input or report the gap.

## Escalation policy schema

One policy covers one event in one scope. Scope is the org (`departmentId: null`) or one unit.

Events:

| Event | Subject | Applies when |
|---|---|---|
| `issue.unassigned` | issue | Open issue in a `started` status with no assignee. |
| `issue.stalled` | issue | Open started issue with an assignee but no active execution; anchor is the latest activity. |
| `issue.overdue` | issue | Open issue with a due date, not finished or cancelled. |
| `issue.status_aged` | issue | Open issue sitting in one of the policy's `statuses` past a step's `afterMinutes`; anchor is the status entry time (`statusEnteredAt`), so comments and edits do not re-arm. Requires a `statuses` set. |
| `approval.pending` | approval | Pending approval. Approval escalation is notify-only. |

A step is `{ afterMinutes, target, action }`:

- `afterMinutes` is an integer offset from the event anchor. Negative values are allowed only for `issue.overdue` (minutes before the due date). A step fires once per `(step, subject, anchor)`; activity or reassignment creates a new anchor and re-arms the subject.
- Targets: `{kind:"subject-lead"}`, `{kind:"assignee"}`, `{kind:"assignee-department-lead"}`, `{kind:"department-lead",departmentId}`, `{kind:"lead-chain",departmentId?}`, `{kind:"org-role",role:"owner"|"admin"}`, `{kind:"department-members",departmentId}`, `{kind:"actor",actorId}`. Targets resolve at fire time and are never stored resolved.
- Actions: `{kind:"notify"}` fans out to all resolved active targets; `{kind:"assign"}` needs exactly one actor and skips a same-assignee; `{kind:"set_status",statusKey}` moves the issue through the normal status use case. `assign` and `set_status` are rejected on `approval.pending`.
- `notify` fans out to at most 50 recipients and reports truncation. `assign` does not accept `assignee`, `org-role` or `department-members`; those are notify-only. `lead-chain` assigns only its first accountable actor.
- A policy has at most 10 steps. One policy per event per scope, enforced by unique scope indexes.
- Policy selection walks the subject's owning unit and its ancestors: the nearest **enabled** unit policy wins; otherwise the **enabled** org policy applies. A disabled unit policy does not shadow the org fallback and does not suppress it for its subtree. There is no stacking.
- `issue.status_aged` (status SLA) policies carry a `statuses` set — one or more status keys, no duplicates — and fire on open issues sitting in any of them. `statuses` is accepted only on `issue.status_aged` policies; other events reject it.
- A `issue.status_aged` policy lives in exactly one scope: a board (`boardId`), a unit (`departmentId`) or the org (both `null`); `boardId` together with `departmentId` is refused. Status sets must not overlap within one scope: a create or update that overlaps another policy's set is refused with the conflicting policy ids.
- Selection for `issue.status_aged` is board → unit → org without stacking: the board's watchdog (created by the board author with the issues tool `board_watchdog_set`) wins, otherwise the owning unit and its ancestors, otherwise the org policy.
- No default is seeded for `issue.status_aged`: defaults cover only the three events above. A "blocked > 4 h → owner" SLA is a policy the admin creates — it is not built-in.
- `effectiveFrom` prevents edits from backfilling: a step edit or re-enable applies only to anchors at or after the new timestamp. No historical backfill.
- Defaults are seeded once per org by `escalation_seed_state`: 3 org policies with 8 steps in total (`issue.unassigned` 2 h/24 h/72 h, `issue.stalled` 24 h/72 h/7 d, `approval.pending` 1 h/8 h). The first policy read or sweep claims the marker. Deleting a default after the marker does not recreate it. An org with its own policy for an event receives only the missing defaults.
- Manual escalation belongs to the issues tools: `issue_escalate` previews and fires the first pending step for one issue. When that step has no reachable target, the preview offers `advance`; `advance=true` is opt-in, skips the unresolved earlier steps for this anchor and records them as `manual-skip` in the audit trail. This surface edits policy definitions and never fires an escalation. Use `issue_escalate` when the owner wants one subject escalated now; use `org_escalation_policy` actions when the owner wants future subjects handled differently.
