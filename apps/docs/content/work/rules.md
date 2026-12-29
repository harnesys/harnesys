---
title: "Board rules and scripts"
order: 4
description: "Board rule triggers, conditions, actions, guards, script and workflow steps, and the fire trail for debugging."
---

# Board rules and scripts

Board rules live on a board and run on cards. A rule has an id, optional name (1–120 characters), `trigger`, `conditions` (array, ANDed), `guards` (array), `actions` (non-empty array), `position`, and `enabled`. Rules are evaluated in ascending `position` (ties by creation time, then id); disabled rules are reported as skipped with reason `disabled`. Every matching rule's actions run in order except that the first `assign` wins (`assignment-taken` for later assigns, whose other actions still run) and `stop` halts evaluation. Editing is done in the board's **Automation flow** side panel or via **Rules — <column>** footer, with the board rules editor's **Test on an issue** preview; the API is `POST /api/orgs/:orgId/boards/:boardId/rules`, `PATCH|DELETE :boardId/rules/:ruleId`, and `PUT :boardId/rules/order` (the `board_rule_save` and `board_rule_delete` tools; reorder with `board_rule_save` passing `ruleId` and `position`). Saving validates that referenced labels, actors, units, agents, execution profiles, and published workflows exist; unknown references fail instead of saving a dead rule. `board_rule_save` with `preview: true` and `issueId` evaluates the payload through the real engine and writes nothing; saving without preview returns `{ board, flow }`.

## Rule triggers

| Trigger | Required | Optional | Fires when |
| --- | --- | --- | --- |
| `status_entered` | `statusKey` | — | A card enters the column. Agent runs only start in `started` columns. |
| `issue_created` | — | — | A card is created on the board. |
| `run_settled` | `outcomes` (one or more of `completed`, `failed`, `budget-exhausted`, `cancelled`) | `statusKey`, `verdicts`, `noVerdict` | An agent run settles. `statusKey` pins the rule to the run's source column; omit only for a legacy global rule. A pinned rule fires only while the card still sits in that column. `cancelled` matches only when listed. |
| `script_settled` | `step`, `outcomes` (`completed`, `failed`, `timeout`, `cancelled`) | `statusKey`, `verdicts`, `noVerdict` | A `run_script` step settles. `step` must match a `run_script` action's step slug (`^[a-z0-9][a-z0-9_-]{0,48}$`); `statusKey` pins the waiting column. |
| `workflow_settled` | `step`, `outcomes` (`completed`, `failed`, `timeout`, `cancelled`) | `statusKey`, `verdicts`, `noVerdict` | A `run_workflow` step settles. Same step and pinning rules as scripts. |

On all three settled triggers, `verdicts` (array of 1–20 unique lowercase tokens, each `^[a-z0-9][a-z0-9_-]{0,38}$`) and `noVerdict: true` are mutually exclusive. A rule without either matches any verdict including none; `verdicts` requires a recorded token in the list; `noVerdict` requires no recorded token. Outcomes, `statusKey`, and the verdict filter are ANDed. The editor labels the verdict mode **Any verdict**, **Specific verdicts**, and **No verdict branch**.

`issue_created` and `status_entered` rules fire in the same create/move transaction; `run_settled`, `script_settled`, and `workflow_settled` rules fire when the corresponding execution settles. A `run_settled` rule with `statusKey` and a `set_status` action is a declared settle edge for [Board flow](/work/flow/); its target column's entry rules run in the same fire. The rule engine is shared by the create, move, settle, script/workflow settlement, reconciler, and preview paths; a trigger with no matching rule produces no actions.

## Conditions

All conditions must match (AND). Each has a `type` and its fields:

| Type | Fields | Meaning |
| --- | --- | --- |
| `has_label` | `labelId` | The card has the label. |
| `has_not_label` | `labelId` | The card does not have the label. |
| `has_priority` | `priority` (`1`–`4`) | The card priority matches. |
| `has_type` | `issueType` | The card type matches one of the nine issue types. |
| `has_open_blockers` | `value` (boolean) | Whether the card has at least one open `blocks` blocker. |
| `assignee_kind` | `value` (`user`, `agent`, `none`) | The assignee kind matches. |
| `attempts` | `scope` (`status`, `assignee`, `rule`), `op` (`gte`, `eq`, `lt`), `value` (non-negative integer) | Counts terminal runs from the execution journal and terminal workflow step/gate runs: runs in the current status, agent executions under the current assignee in that status, or terminal runs attributed to this rule. In-flight runs are never counted. |

The editor's **Only if** section adds conditions with UI labels **Label is**, **Label isn't**, **Priority is**, **Type is**, **Open blockers**, **Assignee kind**, and **Attempts**; with no conditions every matching trigger fires. A condition referencing a label that no longer exists marks the rule skipped with `dead-ref`. Conditions are evaluated at fire time, so reordering rules or editing their conditions changes the winner immediately. Use `attempts` on the exit edge to bound repair loops (for example `attempts(scope: status) lt 3` for retry, `gte 3` to route to a blocked column).

## Actions

Actions run in array order; at least one is required. Every action has a `type`:

| Action | Fields | Behavior |
| --- | --- | --- |
| `assign` | `target` (`actor` with `actorId`; `department-lead` with `departmentId`; `assignee-department-lead`), optional `executionProfileId` | Assigns the card. First assign in the fire wins; later assigns are `assignment-taken`. A target that no longer resolves (`unresolved-target`, `departed-target`, `unsupported-target`) is skipped without consuming the assignment. On a `run_settled` edge an assign starts a run immediately when the target column is started, even for the same agent (retry in place); on other triggers in a started column it may start a run; on non-started columns it only changes the owner. |
| `redispatch` | optional `agentId` | Valid on `run_settled` rules only; starts a run for the current or given agent and lifts the per-status run cap once. |
| `wake_agent` | `agentId` | Deprecated: fires an agent by id directly; prefer a settle/status rule or a platform subscription. |
| `set_status` | `statusKey` | Moves the card; cascades up to 5 transitions and stops on a repeated status. |
| `add_label` / `remove_label` | `labelId` | Mutates the card's labels. |
| `unassign` | — | Clears the assignee. |
| `notify` | `targets` (1–50), `text` (1–2,000 characters) | Sends personal inbox notifications. Targets: `{ targetKind: "actor", actorId }`, `{ targetKind: "department-lead" \| "department-members", departmentId }`, `{ targetKind: "org-role", role: "owner" \| "admin" }`, `{ targetKind: "assignee" }`, `{ targetKind: "assignee-department-lead" }`, `{ targetKind: "author" }`. Targets resolving to nobody skip the notification as `unresolved-target`, `departed-target`, or `unsupported-target`. |
| `stop` | — | Halts remaining actions and rules for this fire. |
| `run_script` | `step`, `script`, optional `verdicts`, `phase`, `comment` | Runs a command in the card workspace; see Scripts. |
| `run_workflow` | `step`, `workflowId`, optional `workflowVersion`, `args`, `verdicts`, `phase`, `comment` | Starts a published workflow with inputs `{ issue, args }`; see Workflow steps. |

The editor's **Add action** menu uses labels **Assign to**, **Wake agent**, **Redispatch**, **Move to**, **Add label**, **Remove label**, **Clear assignee**, **Notify**, **Run script**, **Run workflow**, and **Stop here**; **Redispatch** is hidden for non-`run_settled` triggers. `executionProfileId` on an assign action selects the execution profile used to resolve the agent's run.

## Scripts

A `run_script` action runs a shell command in the card's workspace. Fields:

- `step` — lowercase slug (`^[a-z0-9][a-z0-9_-]{0,48}$`) shared with the matching `script_settled` triggers; unique per rule.
- `script` — `command` (required, 1–8,000 characters), optional `args` (up to 64 strings, each 4,000 characters, executed as argv without a shell when present), `shell` (`bash` default, `zsh`, `sh`, `powershell`), `timeoutS` (1–3600, default 30), and `env` (keys matching `^[A-Z_][A-Z0-9_]*$`, values up to 4,000 characters).
- `verdicts` — 0–20 unique lowercase tokens declared on the action. With verdicts declared, stdout on exit 0 must be one JSON object whose `verdict` matches a declared token; invalid or missing output settles `failed`.
- `phase` — `gate` (default) runs before the next dispatch and suppresses it until the script settles; `effect` runs detached as a side effect and never gates dispatch.
- `comment` — `always` (default) posts the outcome on the card, `on_failure` posts unless the outcome is `completed`, `never` posts nothing.

Stdin is one JSON board-script document: `kind`, `step`, `phase`, organization/board/issue context, the issue snapshot, `workspace`, and `firedAt`; it does not repeat the command or args. Exit `0` settles `completed`, non-zero `failed`, a timeout `timeout`, and a cancelled script `cancelled`. Moving the card out of the waiting column cancels an active gate; archiving or deleting the card cancels active scripts with `issue archived`/`issue deleted`; graceful shutdown cancels with `server shutdown`. After a restart, interrupted runs settle `failed` (`interrupted by a server restart`) and interrupted or unhandled settlements replay through `script_settled` branches; stale results from moved/archived cards are ignored.

A running gate or unhandled settlement blocks every dispatch path (rule fire, reconciler, redispatch/nudge/assign/edit) and sets `blockedReason`: waiting/running/awaiting-branch/no-matching-branch messages that name the step and column. An explicit override can bypass a settled failed gate but never a running or unhandled script. `issue_get` returns top-level `scriptRuns` (recent rows with step, status, outcome, verdict, exit code, duration, summary, diagnostics, stdout/stderr tails, `cwd`, matched rule, handled flag), shown in the issue drawer **Script steps** section. Flow warnings are `script-dead-ref` (a `script_settled` trigger names a step no enabled `run_script` declares), `script-duplicate-step` (two enabled rules declare the same step), and `script-missing-branch` (an enabled gate step has no enabled `script_settled` rule; completion re-reconciles while failed/timeout/cancelled blocks).

**Workflow steps** mirror scripts: `run_workflow` takes `step`, `workflowId`, optional `workflowVersion` (integer version number; omit for active), optional `args` object merged into inputs `{ issue, args }`, `verdicts`, `phase`, and `comment`, and requires a published workflow at save time. `workflow_settled` outcomes are `completed`, `failed`, `timeout`, `cancelled`; with declared verdicts a completed workflow result must have a top-level `verdict` in the list or settlement fails with a diagnostic. Gates block with `workflow gate <step> ...` `blockedReason`, moving the card cancels an active gate, archiving/deleting cancels workflow steps, and workflow runs are durable across restarts. Settlement retries after a partial failure resume the matched branch (including target-column `status_entered` assign/dispatch) when the card still sits in the branch's target column; a card that moved elsewhere is treated as stale. `issue_get` returns top-level `workflowRuns` (limit 20) with run id, phase, status, outcome, verdict, result, error, matched rule, and handled flag; the drawer shows **Workflow runs** with a **Run workflow** runner for ad-hoc runs (published workflow/version, JSON args, issue snapshot, confirmation). Warnings are `workflow-dead-ref`, `workflow-duplicate-step`, and `workflow-missing-branch`. See [Workflows](/automation/workflows/) for the runtime.

## Guards

Guards are checks evaluated before a rule dispatches an agent. Each guard has `check`, `onFail`, and optional `reason` (up to 500 characters):

| Check | Passes when |
| --- | --- |
| `has_source` | The card has a source bound. |
| `has_branch` | The card has a non-empty branch. |
| `has_label` | The card has the label (and the label exists). |
| `has_not_label` | The card does not have the label (and the label exists). |
| `no_open_blockers` | The card has no open `blocks` blockers. |

`onFail` is `block` or `needs_owner` (both stop the dispatch and set a visible `blockedReason` on the card) or `skip` (quietly suppresses this attempt without a blocked banner, leaving a suppressed fire-trail entry; the reconciler retries on later passes). If `reason` is omitted, the check's default message is used (`a source repository is required`, `a branch is required`, `a required label is missing`, `a forbidden label is present`, `open blockers must be resolved first`). The editor **Guards** section labels the on-fail options **Block**, **Needs owner**, and **Skip rule**. Guards gate dispatch only; a matched rule's status move, label changes, and notifications still apply. A guard-blocked card reports `blocked-by-guard` with the guard reasons in `issue_get.reason.detail`.

## Fire trail and debugging

Every dispatch attempt appends to the card's `fireTrail` (bounded history) with `agentId`, `statusKey`, `ruleId` (winner only), `runId` when a run was created or queued, `reason` (`rule` or `override`), `outcome` (`fired`, `queued`, `thread-busy`, `failed`, `suppressed`), optional `reasonCode` (inactive reason such as `capacity` or `cap-reached`), `error`, `retryAt` (busy/failed retries about 60/120 seconds later), and `at`. The issue drawer **Fires** section lists entries newest-first with agent, reason badge, outcome badge, column, rule, time, retry time/error, and a **Re-run** button on the latest failed entry (which calls `issue_nudge`).

Debug with these surfaces:

- **Flow panel**: warning rows name the rule or column and fix; **Dry run on a card** simulates column entry or a settle with outcome and optional verdict; **Test on an issue** in the rules editor previews the saved rules.
- **Rule trace**: `issue_move` and the status-update response carry `ruleTrace` (`ruleId`, `matchedRuleIds`, `skippedRules` with reason, `reasonCode`); skip reasons are `dead-ref`, `disabled`, `assignment-taken`, `unresolved-target`, `departed-target`, and `unsupported-target`. Rules absent from both lists did not match trigger or conditions.
- **Card diagnostics**: `issue_get` returns `reason` (first of `done`, `capacity`, `running`, `status-not-started`, `cap-reached`, `waiting-blockers`, `blocked-by-guard`, `assignee-is-human`, `completed-awaiting-transition`, `failed-no-rule`, `no-rule-matched`, `same-assignee`), `blockedReason`, `dispatch`, `next` (`onSettle`, `onStatusEntry`, `watchdog`, `cap`), `lastRun`, `attemptsByStatus`, `attemptsByAssignee`, `scriptRuns`, `workflowRuns`, `fireTrail`, and `escalation`. The **Dependency graph** card detail shows the same reason, next-step projection, attempts, last run, script steps, workflows, route, and watchdog.
- **Preview before acting**: `issue_move` `preview=true` returns the projected `targetStatusKey`, `finalStatusKey`, assignee, label changes, notifications, rule trace, and `dispatch` (`fire`, `waiting`, `blocked`, `none`); `board_rule_save` `preview=true` projects a rule payload on a real card and includes `scripts`/`workflows`.

If a card is not running, fix the cause named by `reason` and `blockedReason` (clear blockers, adjust guards, raise the cap or use an explicit action, wait for capacity or an active run), then act once: `issue_nudge` re-fires within the cap, `issue_redispatch` forces a fresh dispatch and lifts the cap, or the rule edge moves it on settle. Avoid calling `issue_move` when `issue_get.next.onSettle` names a `targetStatusKey`; the platform moves the card on settle.
