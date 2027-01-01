# Board rule save reference

> New work uses the unified action tools (`issue`, `issue_write`, `issue_edit`, `issue_dispatch`, `issue_links`, `issue_board`, `issue_board_rules`) in [tools.md](tools.md); the legacy
> tool names in this file remain supported aliases with the same results.

Field-level contract for `issue_board_rules` action `rule_save` and `rule_delete` (legacy `board_rule_save` / `board_rule_delete`). The edge model, verdict
semantics, script/workflow behavior and business recipes live in
[board-rules-verdicts.md](board-rules-verdicts.md); board-wide audit warnings live in
[tools.md](tools.md).

## Arguments

| Field | Required | Contract |
|---|---|---|
| `boardId` | yes | Board id from `issue_board_list`. |
| `ruleId` | update only | Id of an existing rule on that board. Omit to create. Unknown ids fail instead of creating; passing `ruleId` with only `position` reorders. |
| `name` | no | Human-readable title shown in the board rules list (trimmed, 1..120 chars). |
| `trigger` | create yes | Trigger object; required fields depend on `type` (see Triggers). |
| `conditions` | no | Array of ANDed conditions (default `[]`). |
| `guards` | no | Array of dispatch guards (default `[]`). |
| `actions` | create yes | Non-empty array of actions run in order. |
| `position` | no | Order evaluated at fire time; lower runs first; defaults to the end of the board rules. |
| `enabled` | no | Defaults to `true`. |
| `preview` | no | When `true`, evaluate the payload against `issueId` with the real fire engine and write nothing. |
| `issueId` | with `preview` | Card the payload is evaluated against; ignored without `preview`. |

Update semantics: with `ruleId`, every omitted field keeps its current value (`trigger`,
`conditions`, `guards`, `actions`, `name`, `position`, `enabled`). The tool merges the update with
the existing rule, validates the merged rule against the contracts `BoardRuleInputSchema`, and
throws an explicit error naming the field path and next step on invalid input. Resolve `labelId`
via `label` action `list`, actor ids via `org_directory` (`includeDelegates: true` for helper
agents), status keys via `issue_board_list` and workflow ids from published workflows.

## Triggers

All triggers require `type`. Step slugs match `^[a-z0-9][a-z0-9_-]{0,48}$`. Verdict tokens match
`^[a-z0-9][a-z0-9_-]{0,38}$` (1..20 unique tokens).

| `type` | Required | Optional | Behavior |
|---|---|---|---|
| `status_entered` | `statusKey` | — | Fires when a card enters that column (only `started` columns fire agents). |
| `issue_created` | — | — | Fires when an issue is created on the board. |
| `run_settled` | `outcomes` | `statusKey`, `verdicts`, `noVerdict` | Fires when an agent run settles. `outcomes` is a non-empty subset of `completed`, `failed`, `budget-exhausted`, `cancelled`; `cancelled` matches only when listed. `statusKey` pins the rule to the run's source column; omit it only for a legacy global rule. A pinned run rule fires only while the card still sits in that column. |
| `script_settled` | `step`, `outcomes` | `statusKey`, `verdicts`, `noVerdict` | Branches on a `run_script` step settlement. `step` must match a `run_script` action step. `outcomes` is a non-empty subset of `completed`, `failed`, `timeout`, `cancelled`. `statusKey` is the column where the card waits for the script; omit for a legacy global rule. |
| `workflow_settled` | `step`, `outcomes` | `statusKey`, `verdicts`, `noVerdict` | Branches on a `run_workflow` step settlement. `step` must match a `run_workflow` action step. `outcomes` is a non-empty subset of `completed`, `failed`, `timeout`, `cancelled`. `statusKey` is the column where the card waits; omit for a legacy global rule. |

`verdicts` and `noVerdict: true` apply to `run_settled`, `script_settled` and `workflow_settled`:

- `verdicts` — fire only when the settled run, script or workflow recorded a listed verdict token.
  A settle without a verdict never matches.
- `noVerdict: true` — fire only when no verdict was recorded.
- They are mutually exclusive (a rule cannot require a verdict and its absence); leaving both out
  matches any verdict, including none. Outcomes and the verdict filter are ANDed.
- `outcomes` is required for every `*_settled` trigger: there is no "all outcomes" default.

## Conditions

Conditions are ANDed. Each entry requires `type` plus the fields for that type:

| `type` | Fields |
|---|---|
| `has_label` | `labelId` (uuid from `label` action `list`) |
| `has_not_label` | `labelId` (uuid) |
| `has_priority` | `priority` (integer 1..4) |
| `has_type` | `issueType` (one of `initiative`, `epic`, `story`, `task`, `bug`, `research`, `feature`, `improvement`, `review`) |
| `has_open_blockers` | `value` (boolean) |
| `assignee_kind` | `value` (`user` \| `agent` \| `none`) |
| `attempts` | `scope` (`status` \| `assignee` \| `rule`, counting terminal agent executions plus settled rule-driven workflow step/gate runs), `op` (`gte` \| `eq` \| `lt`), `value` (non-negative integer counter) |

Use `attempts` conditions to bound repair loops; `scope: status` counts terminal runs in the current
status, `assignee` counts agent runs under the current assignee, `rule` counts runs attributed to
this rule. Manually started card workflows (`rule_id` null) are not counted.

## Guards

Guards are checks required before the rule dispatches an agent. Each entry requires `check` and
`onFail`; `reason` is optional text (trimmed, up to 500 chars).

- `check.type`: `has_source`, `has_branch`, `has_label` (requires `labelId`), `has_not_label`
  (requires `labelId`), `no_open_blockers`.
- `onFail`: `block` or `needs_owner` stops the dispatch and sets a visible `blockedReason` on the
  issue; `skip` quietly suppresses this attempt (no `blockedReason` banner, only a suppressed
  `fireTrail` entry) and the reconciler retries it on later ticks.

## Actions

Actions run in order; `actions` must contain at least one entry. Every action requires `type`.

| `type` | Required | Optional | Behavior |
|---|---|---|---|
| `assign` | `target` | `executionProfileId` | Assigns the card. `target.kind`: `actor` (with `actorId` from `org_directory` — people and agents share one id space; not `agentId`), `department-lead` (with `departmentId`), `assignee-department-lead` (no extra field). The first assignment in a fire wins; later assigns are skipped as `assignment-taken`. Works on `run_settled` edges. |
| `redispatch` | — | `agentId` | Starts a fresh run for the current or given agent and lifts the per-status run cap once. Valid only on `run_settled` rules; `agentId` is an agent id from `org_directory`. |
| `wake_agent` | `agentId` | — | Deprecated: fire an agent by id directly. |
| `set_status` | `statusKey` | — | Moves the card to that column of the board. Cascade stops after 5 transitions or a repeated status; a `started` target starts the next owner. |
| `add_label` | `labelId` | — | Adds a label (uuid from `label` action `list`). |
| `remove_label` | `labelId` | — | Removes a label (uuid). |
| `unassign` | — | — | Clears the assignee. |
| `notify` | `targets`, `text` | — | Posts a notification. `text` is trimmed, 1..2000 chars. `targets` is a non-empty array (max 50 in contracts) of `{ targetKind, ... }`: `actor` + `actorId`, `department-lead`/`department-members` + `departmentId`, `org-role` + `role` (`owner` \| `admin`), or no extra field for `assignee`, `assignee-department-lead`, `author`. |
| `stop` | — | — | Halts rule evaluation for this fire: no later actions, rules or notifications run. |
| `run_script` | `step`, `script` | `verdicts`, `phase`, `comment` | Runs a command in the card workspace and settles a `script_settled` branch. See Scripts. |
| `run_workflow` | `step`, `workflowId` | `workflowVersion`, `args`, `verdicts`, `phase`, `comment` | Starts a published workflow and settles a `workflow_settled` branch. See Workflows. |

Reference validation on save: labels, actors, units, agents, execution profiles and published
workflows must exist in the organization; unknown references fail with a named error instead of
saving a dead rule.

## Scripts

A `run_script` action runs a command in the card workspace. The matching `script_settled` trigger
branches on its settle.

- `step` — lowercase slug shared by the action and its `script_settled` triggers; a step is unique
  per rule.
- `script` — requires `command` (trimmed, 1..8000 chars); optional `args` (array of up to 64
  strings, each up to 4000 chars), `shell` (`bash` default, `zsh`, `sh`, `powershell`), `timeoutS`
  (integer 1..3600, default 30) and `env` (string values up to 4000 chars; keys must match
  `^[A-Z_][A-Z0-9_]*$`).
- Input: stdin is the board-script JSON document (`kind`, `step`, `phase`, org/board/issue context,
  `workspace`, `firedAt` and the issue snapshot). It does not repeat the script's `command` or
  `args`.
- Output and outcomes: with declared `verdicts`, stdout must be a single JSON object whose `verdict`
  matches one of them; invalid or missing output settles `failed`. Exit 0 settles `completed`,
  non-zero `failed`, a timeout settles `timeout` (separately from `failed`), and a stopped script
  settles `cancelled`.
- `verdicts` — 1..20 unique lowercase tokens declared on the action; branch on them with
  `script_settled` `verdicts` (or catch the absence with `noVerdict: true`).
- `phase` — `gate` (default) runs before the next dispatch and suppresses it until the action
  settles; a running gate or unhandled settlement blocks every dispatch path. `effect` runs
  detached as a side effect and never gates dispatch.
- `comment` — `always` (default) posts the outcome on the card; `on_failure` posts unless the
  outcome is `completed` (`failed`, `timeout`, `cancelled`); `never` posts nothing.
- Lifecycle: moving the card out of the waiting column cancels an active gate; archiving/deleting
  cancels active scripts; graceful shutdown cancels with `server shutdown`; restart recovery replays
  interrupted or unhandled settlements through `script_settled` (interrupted runs settle `failed`
  with `interrupted by a server restart`; stale results from moved/archived cards are ignored).
- Preview exposes `scripts` and `issue_get.scriptRuns` lists recent step runs. `board_flow_get`
  warns `script-dead-ref` (trigger names a step no enabled `run_script` declares),
  `script-duplicate-step` (two or more enabled rules declare a step) and `script-missing-branch`
  (an enabled gate step has no enabled `script_settled` rule; completion re-reconciles while a
  failed/timed-out/cancelled gate blocks the card). Script warnings appear on `manual` boards too.

## Workflows

A `run_workflow` action starts a published workflow from a card; a `workflow_settled` trigger
branches on its result.

- `step` — lowercase slug shared by the action and its `workflow_settled` triggers; unique per rule
  and cannot collide between `run_script` and `run_workflow`.
- `workflowId` — required id of a published workflow in this organization.
- `workflowVersion` — optional integer >= 1 to pin a published version; when omitted the active
  published version at fire time is recorded.
- `args` — optional JSON object merged into the workflow inputs as `{ issue, args }` (issue
  snapshot plus arguments).
- `verdicts`, `phase`, `comment` — same contract as `run_script`. With declared `verdicts`, the
  workflow result must have a top-level `verdict` in that list when the outcome is `completed`;
  otherwise the settlement is `failed` with a diagnostic. Keep action verdicts aligned with the
  workflow `outputSchema`.
- Gates block dispatch with `workflow gate <step> ...` `blockedReason`; a completed gate without a
  branch re-reconciles the card, while failed/timeout/cancelled gates without a branch block it.
  Moving the card out of the column cancels an active gate and stale results are ignored; archiving
  or deleting cancels active workflow steps. Workflow runs are durable: shutdown/restart keeps them
  alive and reconciles unfinished rows.
- `board_flow_get` lists `workflows` and adds `workflow-dead-ref`, `workflow-duplicate-step`,
  `workflow-missing-branch` warnings for new constructs; preview includes `workflows` and evaluates
  `workflow_settled` payloads with `workflowOutcome`/`workflowVerdict`/`workflowStep`.

## Preview

`preview=true` requires `issueId`, runs the payload through the real fire engine and writes
nothing. The projection carries:

- `matchedRuleIds`, `skippedRules` (with `ruleId`, `reason`, optional `reasonCode`), `finalStatusKey`,
  `targetStatusKey`, `assignee`, `executionProfileId`;
- `addLabelIds`/`removeLabelIds`, `unassign`, `notifications`, `stopped`;
- `dispatch`: `fire` | `waiting` | `blocked` | `none` (`waiting` for a resolved gate script, even
  without an assignee; `blocked` for an active gate already blocking the current column, even if
  the payload also has a gate script; the old column's gate is ignored when previewing a move
  elsewhere; `none` when no agent would be assigned);
- `scripts` and, when present, `workflows`.

A verdict-filtered `run_settled` payload is evaluated once per outcome × verdict in one projection,
so branches that cannot co-occur in a single run may both appear, while `matchedRuleIds` for the
previewed rule is exact. An unsaved preview rule uses the stable preview-only ruleId
`00000000-0000-4000-8000-000000000000` in `matchedRuleIds`/`scripts[].ruleId` while top-level
`ruleId` stays `null`.

## Save, delete and flow warnings

A save without `preview` returns `{ board, flow }`. `board_rule_delete` requires `confirm: true` and
returns `{ deleted: true, board, flow }`. `flow` is the board's settle graph after the change:
`{ mode, warnings }`, where `mode` is `flow` or `manual`. In `flow` mode the pipeline is ready only
when `warnings` is empty; each warning names the column or rule at fault and the fix. Manual boards
carry no graph warnings but still report script warnings (`script-dead-ref`,
`script-duplicate-step`, `script-missing-branch`); workflow constructs add `workflow-dead-ref`,
`workflow-duplicate-step` and `workflow-missing-branch`. Read `flow.warnings` after every change;
`board_flow_get` returns the same audit with `nodes`, `edges`, `scripts` and `workflows`. Full
warning fixes: [recipes.md](recipes.md#recipe-build-a-flow).
