---
title: "Issues"
order: 2
description: "Creating and editing issue cards: fields, labels, assignments, attachments, comments, verdicts, moving, closing, archiving, and deleting."
---

# Issues

## Creating issues

In the WebUI, the plus button in a non-closed column opens a draft issue in the issue drawer. The draft starts with the title "New issue", the board's entry column (or the clicked column), priority **Medium** (`3`), type `task`, empty labels, and no source. Edit the title, Markdown description, status, assignee, type, priority, start date, due date, labels, and source/branch, then click **Create Issue** (or press the save shortcut). The same drawer edits existing issues and saves with **Save Changes**.

The REST endpoint `POST /api/orgs/:orgId/issues` and the `issue_create` tool accept:

| Field | Notes |
| --- | --- |
| `boardId`, `title` | Required for a single create (title trimmed, non-empty). |
| `description` | Markdown body, default empty. |
| `statusKey` | Any board column; omitting it uses the entry column. Unknown keys fail listing the board statuses. |
| `priority` | Integer `1`–`4`; API/tool and WebUI draft default `3` (Medium). |
| `type` | `initiative`, `epic`, `story`, `task`, `bug`, `research`, `feature`, `improvement`, `review`; default `task`. |
| `labels` | Label ids or exact existing titles. |
| `assigneeActorId` | Canonical actor id (person or agent). `assigneeAgentId` is a deprecated agent-only alias; passing both fails. |
| `parentIssueId` | Any existing issue; no depth limit. Subtasks are created from the drawer with **Add Subtask**, inherit the parent status and source, and pick a child type (`initiative` → `epic`, `epic` → `story`, `story` → `task`, otherwise `task`). |
| `startDate`, `dueDate` | ISO 8601 date-time with offset/`Z` or a `YYYY-MM-DD` day. A day is all-day in the organization timezone (start at local midnight, due at local end of day). `startDate` must not be after `dueDate`; the drawer clamps the other date when you cross them. |
| `dependencies` | `{ dependsOnIssueId, type }`, with `type` `blocks` (default), `relates`, or `duplicate`. Self-edges and `blocks` cycles are rejected; dependency links are inserted before rules fire. |
| `sourceId`, `workspaceSubpath`, `branch`, `worktreeOnStatus` | Location binding: source root, relative subfolder without `..`, git branch, and the card's `worktreeOnStatus` status key that auto-creates a worktree when the card enters that status (`worktreeOnStatus` requires source and branch). `issue_update` can change the location while the card's own active run is running; another agent's active run returns `IssueHasActiveRun`. |
| `clientKey` | Per-board retry-safe key (max 128). Repeating it returns the existing card with `created: false` and fires nothing. |
| `deferRules` | Creates without firing rules; the WebUI draft does this and `POST :issueId/commit` applies rules after editing. |

In the issue drawer, the source subfolder saves on Enter or when the field loses focus, **Create worktree** pre-creates the branch worktree, and **Run details** holds profile, run, worktree, and placement information. The Escalation block shows the current state and its primary action (**Escalate** or **Reassign**) in the header, while policy details and escalation history stay collapsed until opened.

A created issue fires `issue_created` and the entered status's `status_entered` rules. If rules assign an agent in a started column, a run starts unless open `blocks` blockers suppress it; the result carries `fireSuppressed` with the blocker ids and titles, and the move/create still happens. A person assignee never starts a run. Batch creation accepts an `issues` array with top-level defaults; each entry succeeds or fails independently and returns `{ created, duplicates, issues, failed, warning? }`. When connected non-default repositories exist and a card has no source binding, the result includes a warning naming them.

## Searching issues

`GET /api/orgs/:orgId/issues?query=...` and the `issue_list` tool's `query` filter search issue titles and descriptions. The query is full-text: it is split into words, matching is case-insensitive, every word must match, and a word matches any word in the title or description that starts with it (so `auth` matches `Authentication`). The query is limited to 200 characters; an empty query is ignored. Search combines with the other list filters (`boardId`, `statusKey`, assignee, `includeArchived`) instead of replacing them, and archived issues remain hidden unless `includeArchived=true`.

On a board, the search icon in the header expands into the **Search issues** field and focuses it; it filters the loaded board cards in the Board, List, and Roadmap views with the same word-prefix matching, and the clear button resets the query while Escape or clicking outside closes it and clears the search. On mobile the search control sits below the header.

## Labels

Labels are organization-wide, shared by all boards. Each label has a title and hex color (default `#6b7280`; palette names are accepted and resolved to hex). Manage them under **Board settings → Labels** with **New label**, editing a label's name/color with **Save changes**, or deleting it. In the issue drawer, **Add label** opens the label picker; chips can be removed inline. Labels are used by rule conditions (`has_label`, `has_not_label`), guards, actions (`add_label`, `remove_label`), issue filters, roadmap/list views, feed tags, and search. Deleting a label clears it from every issue (`clearLabelFromAll`) and emits `label-deleted`; rules that reference the missing label id are skipped as `dead-ref` until edited. The REST controller is `/api/orgs/:orgId/labels` (`desk.write` for create/update/delete); the `label` tool also supports create/delete batches and `confirm: true` for deletion.

## Assignments

An issue has at most one assignee actor (`assigneeActorId`), with `assigneeKind` `user`, `agent`, or `none`; `assignee` carries the resolved actor ref, and `assigneeAgentId` remains as a derived compatibility alias for agent assignees. The **Assignee** field in the issue drawer opens a picker grouped into people, agents, and units. Picking a unit assigns the target `department-lead`; the API also accepts `{ kind: "assignee-department-lead" }`. Active actors are assignable; inactive agents are marked in the picker.

Every assignment change is recorded in the assignment ledger and shown in the drawer's **Assignment history** popover: from, to, by, time, reason (`manual`, `create`, `rule`, `escalation`, or `departure`), rule id, escalation event id, and note. `GET /api/orgs/:orgId/issues/:issueId/assignments` and `issue_assign`/`POST :issueId/assign` and `unassign` work with the same history. Assigning an agent in a started column is an explicit assignment that may start a run (subject to guards, blockers, and run cap); assigning a person records ownership without running. If a run is active when the assignee changes, the API refuses with `IssueHasActiveRun` unless `stopActiveRun: true`; the WebUI asks **Stop the current run and assign?** / **Stop run and continue**. Unassigning behaves the same. `issue_update` can also set `assigneeActorId`/`assigneeAgentId` (null clears it). Issue drawer labels show live dispatch state under the assignee, such as `Running: <agent>`, `Waiting on <person>`, `Blocked: ...`, or `Unassigned`.

## Attachments and comments

The drawer's **Attachments** section accepts files through **File**, drag-and-drop onto the dropzone, paste, or the source file picker. Files are limited to 20 MB each; images can preview inline, and text-like files preview in the viewer. **Source** attachments reference a file inside a connected source by `sourcePath` (or `sourceRoot` + `filePath`) and open in the IDE; uploaded **file** attachments also open in the IDE. Hover a tile and use its delete button to remove an attachment. Attachments are stored per issue and served with inline disposition for images and attachment disposition for other files. The card shows an attachment count.

**Comments** are listed newest at the bottom with author avatar, display name, time, and an `AI` badge for agent authors; human authors show a person avatar. The composer takes plain text (not Markdown) and sends with the button or Enter. Agents add comments with `issue_comment`; host notices (`Host notice: Run <runId> ...`, `Run stopped`, script/workflow gate messages) also appear as comments. Verdict notes and escalation notes can post comments. The card shows a comment count.

**Dependencies** are edited in the drawer's **Dependencies** section: **Add** opens a dialog with **Dependency Type** (`blocks`, `relates`, `duplicate`) and **Select Target Issue**; listed rows show `depends on` for outgoing edges and `is blocked by` for incoming edges and can be removed. **Subtasks** lists child issues and offers **Add Subtask**; the header shows **Subtask of** with a link to the parent.

## Verdicts

A verdict is the business result of a run, separate from the run's terminal outcome. The active agent records it with the `issue_verdict` tool (`{ issueId, verdict, note? }`; no REST route or board button sets it): `verdict` must match `^[a-z0-9][a-z0-9_-]{0,38}$` (for example `approved`, `rejected`, `won`, `lost`), and the optional note is posted as a normal agent comment. Only the run that owns the card's active execution may call it; no active run, another agent's run, or an already settled run returns a typed error. A later call in the same run replaces the earlier verdict; a settled run is final. Recording a verdict does not move the card: `run_settled` edges filtered by `verdicts` move it on settlement, while edges without `noVerdict` or verdict filters behave as described in [Board flow](/work/flow/). `issue_get.lastRun.verdict` and `issue_list` rows show the last recorded verdict; the board **Automation flow** view shows verdict branches and its dry run accepts a verdict token for simulation.

## Moving and closing

Move a card by dragging it between board columns or by changing **Status** in the issue drawer; the API exposes `PATCH /api/orgs/:orgId/issues/:issueId/status` and `issue_move` (with batch `moves` and a single-card `preview=true` dry run). A move runs the target column's `status_entered` rules in the same fire; `set_status` actions cascade up to five transitions and stop on a repeated status. Moving into a started column with an assigned agent starts a run unless open blockers, guards, a run cap, or a gate suppresses dispatch. Moving out of a column with an active gate cancels that gate. On a flow board, the declared settle edge moves the card when its run settles; `issue_move` is the manual path when no edge covers the outcome.

When the move is made by the card's own active run, it is a **self-handoff**: accepted, the execution becomes `handoff`, the target column resolves the next owner, and the next run starts only after the current run settles (end the turn; do not wait). A move that would start another agent while a run is active returns an active-execution conflict. An explicit `assigneeActorId` on the move overrides rule assignment; open blockers still suppress agent firing and are reported in `fireSuppressed`.

Entering a `finished` or `cancelled` column sets `closedAt` and closes the issue; moving back to an active column clears `closedAt` and emits `reopened`. Closing stops an active run and posts a `Run stopped` comment, except that a run moving its own card into a finished column is exempt (a cancelled column still stops it). Moving a card into finished/cancelled also cancels active gates. To close without moving, there is no separate close endpoint; use the finished/cancelled column. Finished columns with cards offer **Archive all <label> issues** in the column header.

Archiving (`issue_archive`/`PATCH :issueId/archive`, or the card menu) hides a card without deleting it; archiving cancels active scripts and workflow gates with the reason `issue archived`, archives linked issue threads, and cascades to subtasks. Restoring reverses the archive; stale script/workflow results are never replayed. Archiving is also what releases dependents: a blocker counts as closed when its card is archived or sits in a finished/cancelled column. **Delete Issue** in the drawer (or `DELETE /api/orgs/:orgId/issues/:issueId`) stops any active run, cancels script/workflow steps with `issue deleted`, deletes linked issue threads and stored attachments, removes the issue, and emits `issue.deleted`. Archiving a board archives its issues as well; on an archived board the drawer is read-only and issue mutations are rejected.
