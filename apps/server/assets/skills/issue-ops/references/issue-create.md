# issue creation reference

> New work uses the unified action tools (`issue`, `issue_write`, `issue_edit`, `issue_dispatch`, `issue_links`, `issue_board`, `issue_board_rules`) in [tools.md](tools.md); the legacy
> tool names in this file remain supported aliases with the same results.

Field-level contract for `issue_write` action `create` (legacy `issue_create`): single and batch creates, JSON fields, defaults, firing and
validation. Board rules, dispatch and worktree lifecycle live in
[dispatch-lifecycle.md](dispatch-lifecycle.md) and
[board-rules-verdicts.md](board-rules-verdicts.md); the tool catalog is in [tools.md](tools.md).

## Behavior

- A new issue starts in the board entry column (`isEntry` status) unless `statusKey` names another
  status of that board.
- Board rules for the entered status (`issue_created` and `status_entered`) fire on creation.
  Assigning an agent in a `started` column fires that agent; a person never starts a run. Open
  blockers suppress agent firing: the issue is still created and assigned, and the result carries
  `fireSuppressed` naming the blocker ids/titles.
- `dependencies` adds blocker/relation edges at creation, before rules fire, so a new blocker
  already suppresses firing. Use `issue_dependency` to change them later.
- The location belongs to the issue, not the agent: every run on the issue, by any agent it is
  handed to, uses the same source. `issue_create` has no attachment field; attach files after
  creation with `issue_attachment_add`.

## Fields

Every field is optional at the top level except that a single create needs `boardId` and `title`,
and each `issues` batch entry needs `title`. Root input is strict (`additionalProperties: false`).

| Field | Type and values | Contract |
|---|---|---|
| `boardId` | string | Board id from `issue_board_list`; must exist and not be archived. In a batch it is the default for entries without their own `boardId`. |
| `title` | string, non-empty | Required for a single create and for every batch entry. Trimmed; empty or whitespace-only fails. |
| `description` | string | Markdown body; defaults to empty. |
| `statusKey` | string | Status key from `issue_board_list`; unknown keys fail naming the board statuses. Omit for the board entry column. |
| `priority` | integer 1..4 | Defaults to 3. |
| `type` | `initiative`, `epic`, `story`, `task`, `bug`, `research`, `feature`, `improvement`, `review` | Defaults to `task`. |
| `labels` | string[] | Label ids or exact existing titles from `label` action `"list"`. Unknown labels fail; create them first with `label` action `"create"`. |
| `assigneeActorId` | string | Canonical actor id from `org_directory`; people and agents share actors. Mutually exclusive with `assigneeAgentId`. |
| `assigneeAgentId` | string | Deprecated alias for an agent assignee; mapped to the agent actor. Mutually exclusive with `assigneeActorId`. |
| `parentIssueId` | string | Existing issue id; any issue may be a parent (no depth limit). |
| `startDate` | ISO 8601 date-time with offset or `Z`, or `YYYY-MM-DD` | Planned start the roadmap bar begins at. A `YYYY-MM-DD` value is all-day and starts at local midnight in the organization timezone. Not used by rules or escalation. Omit for an unscheduled issue. |
| `dueDate` | ISO 8601 date-time with offset or `Z`, or `YYYY-MM-DD` | Deadline; drives escalation at that exact instant. A `YYYY-MM-DD` value is all-day and ends at local `23:59:59.999` in the organization timezone. `startDate` must not be after `dueDate`. |
| `sourcePath` | string | Absolute source root path from `source_list`. A worktree path is rejected; pass the source root. Omitted means the organization default source. Set it for every card that belongs in a connected repository: when connected non-default repositories exist and the card has no bound source, the result carries a `warning` naming them; fix later with `issue_update` `sourcePath`. |
| `workspaceSubpath` | string | Optional subfolder inside the issue source the run works in. Must be relative, non-empty and contain no `..`; validated on creation and created on the first run, shared by every agent. |
| `branch` | string | Git branch for the run; the source must be a git source. With a branch, its worktree is used if it exists, otherwise a checkout on that branch, otherwise a worktree is created automatically and the run waits until it is ready (`Create worktree` still pre-creates it). |
| `worktreeOnStatus` | string | Card field holding a status key from `issue_board_list`: when the card enters that status it auto-creates a worktree for its branch. Requires both `sourcePath` and `branch` (validated at runtime); it is not a column setting. |
| `clientKey` | string, max 128 chars | Per-board retry-safe idempotency key. A repeat with the same key returns the existing card with `created: false` and fires nothing (no rules, dispatch, comments or events). A fresh create is `created: true`. Two identical keys in one batch create once and the second is a duplicate. Use for scheduled or retried creates. |
| `dependencies` | array of JSON objects | Blockers/relations added at creation. Each entry is `{ "dependsOnIssueId": "<issue id>", "type": "blocks" \| "relates" \| "duplicate" }`; `type` defaults to `blocks`. The target must exist; a self edge and a `blocks` cycle are rejected (`relates`/`duplicate` do not create blocker cycles). |
| `compact` | boolean | Top-level only. Returns compact summaries `{ id, title, statusKey, created: false?, fireSuppressed?, warning? }` instead of full issues; batch items shrink too. `created: true` is omitted in compact summaries. |
| `issues` | array of JSON objects | Batch entries with the same fields as the top level; each entry requires `title`. Mutually exclusive with a top-level `title`; an empty array fails (`issues is empty`). Top-level fields (except `issues`, `compact` and `title`) are defaults for entries that omit them; an entry's own value wins. Defaults include `boardId`, `sourcePath`, `branch`, `worktreeOnStatus`, `statusKey`, `priority`, `type`, `labels`, assignee fields, `parentIssueId`, dates, `dependencies`, `workspaceSubpath` and `clientKey` (a top-level `clientKey` with several entries creates the first and makes the rest duplicates). |

## Batch semantics and results

- Entries apply one by one in order. A failed entry never blocks the rest and is reported per
  entry; validation errors on an entry use its index (`issues[0]`).
- Single create returns the created issue (with `created: true`, `fireSuppressed` when open blockers
  suppressed firing, and `warning` when the source warning applies).
- Batch create returns `{ created, duplicates, issues, failed, warning? }`:
  - `created` counts successful non-duplicate creates; `duplicates` counts entries returned with
    `created: false` because their `clientKey` already existed.
  - `issues` holds the successful entries in order (compact summaries when top-level
    `compact: true`); `failed` holds `{ title, error }` for entries whose create threw.
  - `warning` appears when entries without `sourcePath` were created while connected repositories
    exist; it names the affected cards and repositories.

## Validation and errors

The schema enforces field types, `type` and dependency `type` enums, priority `1..4`, `clientKey`
max length 128, `dependencies[].dependsOnIssueId`, and `issues[].title`. Runtime and server
validation add:

| Invalid input | Error and next step |
|---|---|
| Single create without `boardId` or `title` | `Provide boardId and title, or an issues array`; read `issue_board_list` for `boardId`. |
| `title` together with `issues` | `Provide either title or issues, not both`. |
| Batch entry without `title` or with a blank title | `issues[N]: title must be a non-empty string (issue_create title is required)`. |
| Batch entry without `boardId` and no top-level default | `entry needs boardId, or pass a top-level boardId as the batch default`. |
| Both `assigneeActorId` and `assigneeAgentId` | `provide either assigneeActorId or assigneeAgentId, not both`. |
| `worktreeOnStatus` without `sourcePath` or `branch` | `worktreeOnStatus requires sourcePath and branch; pass both on the issue or as batch defaults`. |
| Unknown board or archived board | Board error naming the board id; list boards with `issue_board_list`. |
| Unknown `statusKey` | Error listing the board's status keys; read `issue_board_list`. |
| Unknown label | `unknown label: X (... create it first with label action "create")`. |
| Invalid date or `startDate` after `dueDate` | `invalid issue date: ...` or `startDate must not be after dueDate`; use ISO 8601 with offset/`Z` or `YYYY-MM-DD`. |
| Invalid `workspaceSubpath` | Must be non-empty, relative to the source, and must not contain `..`. |
| Unknown parent/dependency issue, self dependency or blocks cycle | Issue validation error naming the id; check `issue_get`/`issue_list`. |

## Examples

Single issue with labels, assignee and dependencies:

```json
{
  "boardId": "<boardId>",
  "title": "Fix checkout retry",
  "description": "Retries double-charge the card.",
  "statusKey": "doing",
  "priority": 2,
  "type": "bug",
  "labels": ["bug"],
  "assigneeActorId": "<actorId>",
  "sourcePath": "/srv/repos/storefront",
  "branch": "fix/checkout-retry",
  "startDate": "2026-03-03",
  "dueDate": "2026-03-05",
  "dependencies": [{ "dependsOnIssueId": "<issueId>", "type": "blocks" }],
  "clientKey": "checkout-retry-2026-03-03"
}
```

Batch with shared defaults (`compact` applies to the whole response):

```json
{
  "boardId": "<boardId>",
  "statusKey": "backlog",
  "labels": ["bug"],
  "compact": true,
  "issues": [
    { "title": "Fix checkout retry", "priority": 2 },
    { "title": "Add idempotency key", "statusKey": "doing", "clientKey": "idem-key" }
  ]
}
```
