# Board flow

A card travels a declared route without an agent remembering to move it. Behavior here comes from
the rule engine, the settle use case and the move use case; the agent-facing rules are in the
`issue-ops` skill.

## Model

- A **node** is a board column (`status`). Categories are `backlog`, `started`, `finished` and
  `cancelled`; only `started` columns start agent runs.
- An **edge** is a `run_settled` rule pinned with `statusKey` to its source column and carrying a
  `set_status` action, optionally narrowed by `verdicts`. Edges are ordinary board rules: one rule
  table, one engine, no second writer.
- A **verdict** is the run's business result (`approved`/`rejected`, `won`/`lost`, …), recorded by
  the run itself with `issue_verdict`. It is not an outcome and never moves the card.
- A **column executor** is a `status_entered` rule on the column with an `assign` action.
- A dispatched run works and reports: comment the result or the blocker, record the business verdict
  when the role owns one, and end. It does not have to move the card.
- When the run settles in a column with a matching edge, the platform moves the card to the edge's
  target column and starts the next executor.

## Declared vs performed

| Declared on the board | Performed by the platform |
|---|---|
| Column keys, labels, categories, order and entry flags | Resolves the settled run's source column from its requested status |
| Column executor: `status_entered` + `assign` (agent or person) | Runs the matching edge, sets the target status, cascades the target column's `status_entered` rules |
| Edge: `run_settled` with `statusKey` (source), `outcomes`, optional `verdicts` and a `set_status` action | Starts the target executor's run when an agent was assigned in a started column and no blocker or run cap stops it |
| Conditions, guards, run cap and concurrency per column | Records the assignment, move, `fireTrail`, `reason` and `dispatch` state |
| Finished/cancelled target categories | Stops the active run when a card moves into a finished or cancelled column |
| A card moved by its own active run (`issue_move`) | Marks the execution `handoff`, keeps the target owner, starts the next run only after the current run settles |

## Capacity queue

Concurrency limits cap how many root runs a scope may have admitted at once, and how many completion
requests a provider or model may have in flight. An unset limit means no limit at that scope. A run
over a runs limit is created as `waiting` and starts when a slot frees.

| Scale | Scopes | Counts |
|---|---|---|
| Runs | organization, board, column (board status), agent | one slot per admitted root run; board and column count card runs only; agent counts every run of that agent |
| LLM | provider, provider+model | in-flight completion requests |

- **Precedence.** Every set scope is enforced independently; the effective limit is the lowest
  configured value. A run is admitted only when its usage is below the limit of every applicable
  scope; reads name the scope with the least headroom.
- **Runs slots.** Admitted root runs hold a slot: card runs, chats, automations and retries. Child
  runs, compaction runs and approval/ask resumes take no slot. A run parked on `needs_input` keeps
  its slot until it reaches a terminal status. The matrix marks `overLimit` at usage ≥ limit,
  because the next run at that scope is refused.
- **Column is the lease column.** A run admitted in column A keeps counting against column A after
  its card moves to column B; counting uses the column recorded on the admission lease, not the
  card's current column.
- **Queue.** Waiting runs queue by priority with aging, then creation time, then run id. A position
  is the position in the organization's waiting queue, not per scope. Nudges, fresh fires and other
  admissions join it; the only way past a limit is to change the limit. No preemption: lowering a
  limit under current usage blocks new starts only.
- **Retries stay out.** A retry over a full limit is refused: `retry refused, nothing started:
  <scope kind> <scope label> holds <usage> of <limit> runs. A retry cannot queue itself — wait for a
  slot to free, or use issue_nudge to queue a fresh run.`
- **Card surface.** A capacity deferral records a fireTrail `queued` entry with `reasonCode:
  capacity`, the `runId` and the reason text `queued: <usage> of <limit> runs busy in <scope kind>
  <scope label>, position <n> in the waiting queue`; `issue_get.reason.code` is `capacity` only for that reasonCode. A
  placement deferral (no node, profile or workspace ready) keeps recording `fired` with its `runId`
  and never reports `capacity`.
- **Where limits are edited.** Organization concurrency in organization settings; board and column
  limits in board settings (`board` action `update`, `board_status` with action `add`/`update`); agent limit
  in agent execution settings; provider limit in provider settings; model limit in the model dialog,
  separate from the rate-limit buckets.
- **LLM gate order.** A call reserves provider quota first and takes the concurrency slot
  immediately before the provider request; a call waiting on an rpm/tpm window holds no slot, and a
  call waiting for a slot holds no quota reservation.
- **LLM scope.** Only `chat` and `decision` models pass the gate; embeddings, image, speech,
  transcription, rerank, audio and the model probe bypass it, and the UI hides the field for those
  kinds. The effective limit is the lower of provider and model.
- **Concurrency leases.** Provider and model concurrency is enforced by lease rows in
  `model_concurrency_leases`, written by the process that owns the in-flight request and tagged with
  that process's `owner_id`. Postgres leases are org-scoped and durable across processes: admission
  serializes on per-key advisory locks, counts live rows, prunes expired rows on admit and snapshot,
  and release deletes the row, so every node of the organization sees the same counter; a crashed
  node's row stops counting when its `expires_at` TTL is pruned. SQLite leases are also persisted but
  live in the per-org, per-node database: on load the node deletes rows whose `owner_id` is not its
  own current process id (those belong to a dead process, so a crash frees its slots immediately),
  then hydrates its own live rows into the in-memory index used by the fast admission path; snapshot
  reads the live rows from the table exactly as Postgres does, release deletes the row, and teardown
  clears only the in-memory index, leaving own rows counted until they are released or pruned by
  TTL. Neither dialect uses a heartbeat.

## Settle semantics

The settle event carries the outcome: `completed`, `failed`, `budget-exhausted` or `cancelled`.

- **Source column.** The platform resolves the settled run's requested status and evaluates settle
  rules only while the card still sits in that column.
- **Pinned edge.** A rule with `statusKey` matches only in its own source column. It never fires
  from another column.
- **Global rule.** A `run_settled` rule without `statusKey` matches in any column where the card
  did not move during the run. This is the legacy form; pin every new edge.
- **Stale settle.** If the card left the source column during the run (self-handoff), no settle
  rule fires: neither the old column's edge nor a global rule. The execution is released and the
  current column's assignee runs next.
- **Cascade.** `set_status` pushes a `status_entered` event; the target column's rules (conditions,
  guards, `assign`, further `set_status`) run in the same fire. At most 5 transitions; a status
  already visited in the fire stops the cascade (`status-repeat`).
- **Order.** Rules run in ascending `position`, ties by creation time then id. The first `assign` or
  `unassign` wins; later matching rules are reported as `assignment-taken` but their other actions
  still run.
- **Dispatch, not the move, is guarded.** The run cap and open blockers apply to the run the edge
  produces. The card still moves into a finished, cancelled, backlog or human column; it just starts
  no run. Assigning the same agent that just ran does not start another run.
- **Settle classification (flow boards).** On a board in `flow` mode the settled run is classified
  against the board for its column, outcome and verdict. *In place*: the only matching rules carry no
  `set_status` (retry, assign, notify, stop), so the card stays by design and no notice is posted.
  *Dead ref*: the matching rule's `set_status` target column no longer exists; the notice names the
  missing column and the card stays in place. *None*: nothing matches; the notice names the outcome
  and the column, states that no enabled rule covers that outcome there and that the card stays in
  place, and the fix is rule-based — a `run_settled` rule for that column and outcome, or one
  without `statusKey` that covers every column. *Moved*: a matching live rule carries `set_status`;
  see **Matched but blocked** below for the notice when the card did not move. The `none` and
  `dead-ref` notices fire regardless of run silence: a completed run that commented and still
  matched no rule gets one too, because the card did not move. The notice goes to the card and to the
  inbox of the resolved people (assignee, board unit lead, the assignee's unit lead, owners and
  admins; a cancelled run posts the comment without an inbox notification) and is posted once per
  run. A `manual` board posts no uncovered notice, even when an assign-only retry rule covers the
  outcome: no platform transition is declared there, so the owner moves the card by hand. It still
  posts the hand-move notice for an unmoved settle, with no rule claim: a failed, budget-exhausted or
  cancelled run carries its message or closing report plus the cause that the board moves cards by
  hand, and a silent completed run gets the same wording. The audit and the notice share one
  predicate for `flow` mode, not for per-run coverage: `warnings` is per board and existential — an
  edge with a verdict filter counts as coverage although a verdict-less run will not match it —
  while the notice is per run and reads the run's verdict.
- **Matched but blocked.** When a rule with a live `set_status` target matches and the card still
  sits in the column the run was requested for, the host posts `Host notice: Run <runId> ...` saying a
  settle rule covers the outcome but did not move the card, and points at the rule's conditions and
  guards, then `issue_nudge`. A completed run gets this notice only when the run was otherwise silent
  (no comment, no card move, no active execution). The notice never moves or re-fires the card.
- **Moved into a started column with no run.** When a settle edge moved the card into a started
  column and no run became active there, the platform posts an actionable notice naming the column
  and the likely cause: no executor assigned (`status_entered` assign rule missing), the per-column
  run cap reached, or open blockers. The "card stays in place" notice above applies only to an
  unmoved card.
- **A verdict is not an outcome.** The settle event carries the outcome (`completed`, `failed`,
  `budget-exhausted`, `cancelled`) and the run's verdict (or none). A rule without `verdicts`
  matches any verdict; with `verdicts` the run must have recorded one of them, and outcomes and
  verdicts are ANDed. A run without a verdict never matches a verdict-filtered rule. `failed` is
  still a crash/budget outcome, never "rejected"; a run that fails after recording a verdict keeps
  the verdict.
- **Verdict timing.** The verdict belongs to the run's execution row: a new run starts without one,
  a later `issue_verdict` call in the same run replaces it, and a settled run cannot change it. A
  stale settle (card moved mid-run) skips the settle rules and keeps the verdict.

## Verdicts

`issue_verdict { issueId, verdict, note? }` records the business result of the caller's current run.

- The verdict is a validated lowercase token stored on the run's execution row. A new run starts
  without one, the last call in one run wins, and a settled run cannot change it (typed error).
- Only the run working on the card can record it: no active run of the caller, a foreign run and an
  already settled run are refused.
- `note` is optional and is posted as a normal issue comment; the card does not move.
- Edges branch on it: `run_settled` accepts optional `verdicts` (unique, at most 20). A rule without
  `verdicts` keeps matching any verdict; with them the run must have recorded one of the listed
  tokens, and outcomes and verdicts are ANDed.
- No matching edge: the card stays, the run settles, and `issue_get.reason` names the situation
  (`completed-awaiting-transition` for a completed run, `failed-no-rule` for a failed run).
- Inspect declared tokens with `board_flow_get` (`edges[].verdicts`) and
  `issue_get.next.onSettle[].verdicts`; `issue_get.lastRun.verdict` and `issue_list` rows show what a
  settled run recorded. There is no unreachable-verdict warning: tokens are runtime data, not board
  configuration.

## Script steps

A `run_script` rule action runs a command in the card workspace. Its settle event is a
`script_settled` trigger, so a board can gate a dispatch or branch on a script's result without a
second rule table.

- **Action.** `{ type: "run_script", step, script, verdicts?, phase?, comment? }`:
  - `step` is a lowercase slug (`^[a-z0-9][a-z0-9_-]{0,48}$`) naming the step.
  - `script` is `{ command, args?, shell?, timeoutS?, env? }`: `command` is required; `shell` is
    `bash` (default), `zsh`, `sh` or `powershell`; `timeoutS` is 1..3600 (default 30); `env` keys
    match `^[A-Z_][A-Z0-9_]*$`.
  - `verdicts` lists up to 20 lowercase tokens the script may return.
  - `phase` is `gate` (default) or `effect`; `comment` is `always` (default), `on_failure` (posts
    unless the outcome is `completed`) or `never`. A silent `on_failure` success still records the
    run, visible in `issue_get.scriptRuns`.
- **Workspace and I/O.** The command runs with the card workspace as its working directory. stdin
  receives the board-script JSON document: `kind: "board-script"`, `step`, `phase`, `orgId`,
  `boardId`, `boardName`, `issueId`, `statusKey`, `workspace`, `firedAt`, `dryRun: false`, the
  `issue` snapshot and `{ id, name }` for the board. It does not repeat the script's `command` or
  `args`, so a script that inspects stdin never matches its own invocation. When the action declares
  `verdicts`, stdout must be one JSON object with a string `verdict` from that list; an invalid or missing JSON verdict on exit 0
  settles `failed`. Without declared `verdicts`, exit 0 settles `completed` (a JSON object may carry
  `verdict`, `summary`/`message` and `diagnostics`; plain stdout is summarized). A non-zero exit
  settles `failed`, a timeout settles `timeout` (a distinct outcome from `failed`), and a cancelled
  script settles `cancelled`. Outcomes settle like a run's: a script without a verdict matches
  any-verdict branches, a `verdicts` branch requires one of its tokens, and `noVerdict` requires
  none.
- **Phases.** A `gate` script runs before the next dispatch and suppresses it until the script
  settles; the settle branches decide whether the card advances, retries or stops. An `effect`
  script is a detached side effect and never gates dispatch. A completed gate with no matching
  `script_settled` branch re-reconciles the card (so an entry gate before an executor lets that
  executor start); a failed or timed-out gate with no branch leaves the card blocked. A running
  gate and an unhandled settlement also block every dispatch path (rule fire, reconcile,
  `issue_redispatch`, `issue_nudge`, `issue_assign`, edit-assignee) with a `blockedReason`; an
  explicit override (`issue_redispatch`/`issue_nudge`/`issue_assign`/edit-assignee) may bypass a
  settled failed gate, but never a running or unhandled script. `blockedReason` names the phase:
  `script gate <step> is waiting to run in <status>; wait for it to settle before dispatching`
  before execution starts, `script gate <step> is still running in <status>; wait for it to settle
  before dispatching` while it runs, `script gate <step> <outcome> is awaiting its script_settled
  branch; wait for it to settle before dispatching` for an unhandled settlement, and
  `script gate <step> <outcome> has no matching script_settled branch; fix the rule or move the
  card` for a settled failure without a branch.
- **Cancellation.** Moving the card out of its waiting column cancels an active gate for that
  column; archiving or deleting the card cancels all active scripts for it. A graceful shutdown
  cancels active scripts with `script cancelled: server shutdown`. Cancelled runs keep the
  `cancelled` outcome, comment and `scriptRuns` row, and stale results from a card that left the
  column or was archived are ignored (no branch runs, no `blockedReason`).
- **Restart and durability.** A detached script process cannot survive a server restart; a run left
  `running` on boot is settled `failed` with `script interrupted by a server restart`, then every
  interrupted or previously unhandled settlement is replayed through the coordinator so branches,
  gate continuation and blockers are not lost. Settlement handling is retried on transient errors
  and recorded with `matchedRuleId`/`handledAt` in `issue_get.scriptRuns`, so a replay after a crash
  never loses a `script_settled` branch.
- **Branching.** A `script_settled` trigger takes required `step` and non-empty `outcomes`
  (`completed`, `failed`, `timeout`, `cancelled`), optional `statusKey` pinning it to the column
  where the card waits for the script, and optional `verdicts` or `noVerdict: true` (mutually
  exclusive) exactly like `run_settled`. Outcomes, `statusKey` and the verdict filter are ANDed; a
  pinned rule fires only while the card still sits in that column. Declare `verdicts` on the action
  and give reject, error and timeout branches explicit rules. Bound repair loops with `attempts`
  conditions so a repeatedly rejecting script cannot cycle forever.
- **Projection and warnings.** The action is validated by the rule contract, and the same rule
  save/merge path handles scripts. `board_flow_get` includes `scripts`: `step`, `ruleId`, `enabled`,
  `phase`, `command`, `verdicts`, `statusKey` and `branches` (each with `ruleId`, `enabled`,
  `outcomes`, `verdicts|null`, `noVerdict`, `fromStatusKey`, `toStatusKey`, `assignTarget`).
  `board_rule_save preview` may include `scripts` (`ruleId`, `step`, `command`, `verdicts`,
  `phase`). `issue_get` returns recent `scriptRuns` (status, outcome, verdict, exit code, duration,
  summary, diagnostics, output tails, `cwd`, `matchedRuleId` and `handledAt`), and the issue drawer
  shows them in a Script steps panel. Three flow warnings cover script declarations:
  `script-dead-ref` (a `script_settled` trigger names a `step` that no `run_script` action
  declares), `script-duplicate-step` (two or more enabled `run_script` rules declare the same
  `step`; carries `ruleIds`; a duplicate step inside one rule is rejected at save), and
  `script-missing-branch` (an enabled gate `run_script` step has no enabled `script_settled` rule
  for that step; a completed gate re-reconciles, while a failed, timed-out or cancelled gate leaves
  the card blocked). All three script warnings are emitted on `manual` boards too, because scripts
  run independently of settle edges.

Example: a lint gate after the coder run, with pass, reject-repair and error/timeout branches. Each
object is a `board_rule_save` argument; `boardId` is omitted for width.

```json
{
  "name": "Lint gate after coder",
  "trigger": { "type": "run_settled", "statusKey": "doing", "outcomes": ["completed"] },
  "actions": [{
    "type": "run_script",
    "step": "lint",
    "script": { "command": "bun", "args": ["run", "lint:json"], "timeoutS": 120 },
    "verdicts": ["pass", "reject"],
    "phase": "gate",
    "comment": "on_failure"
  }]
}
```

```json
{
  "name": "Lint passed -> review",
  "trigger": {
    "type": "script_settled", "step": "lint", "statusKey": "doing",
    "outcomes": ["completed"], "verdicts": ["pass"]
  },
  "actions": [{ "type": "set_status", "statusKey": "review" }]
}
```

```json
{
  "name": "Lint rejected -> repair",
  "trigger": {
    "type": "script_settled", "step": "lint", "statusKey": "doing",
    "outcomes": ["completed"], "verdicts": ["reject"]
  },
  "conditions": [{ "type": "attempts", "scope": "status", "op": "lt", "value": 3 }],
  "actions": [{ "type": "assign", "target": { "kind": "actor", "actorId": "<coderActorId>" } }]
}
```

```json
{
  "name": "Lint rejected too often -> blocked",
  "trigger": {
    "type": "script_settled", "step": "lint", "statusKey": "doing",
    "outcomes": ["completed"], "verdicts": ["reject"]
  },
  "conditions": [{ "type": "attempts", "scope": "status", "op": "gte", "value": 3 }],
  "actions": [{ "type": "set_status", "statusKey": "blocked" }]
}
```

```json
{
  "name": "Lint error or timeout -> blocked",
  "trigger": {
    "type": "script_settled", "step": "lint", "statusKey": "doing",
    "outcomes": ["failed", "timeout"]
  },
  "actions": [{ "type": "set_status", "statusKey": "blocked" }]
}
```

## Workflow steps

A `run_workflow` rule action starts a published workflow from a card, and a `workflow_settled`
trigger branches on its result. Workflows stay an independent entity; the board keeps only this
thin adapter, its rules, guards, run cap, queue and attempts semantics.

- **Action.** `{ type: "run_workflow", step, workflowId, workflowVersion?, args?, verdicts?, phase?, comment? }`:
  - `step` is a lowercase slug shared with `workflow_settled` triggers and unique per rule; a rule
    cannot declare the same step for both `run_script` and `run_workflow`.
  - `workflowId` and the optional `workflowVersion` must reference a published workflow version at
    save time; when `workflowVersion` is omitted the active published version at fire time is
    recorded in `issue_workflow_runs`.
  - `args` is an optional JSON object. Workflow inputs are always `{ issue, args }` with the issue
    snapshot (`id`, board/status, title/description, labels, assignee, workspace/source fields).
  - `verdicts` lists up to 20 tokens; the workflow result must expose a top-level matching `verdict`
    when the outcome is `completed`, otherwise the settlement is treated as `failed` with a
    diagnostic. `workflow_settled` triggers may filter on `verdicts` or `noVerdict: true`.
  - `phase` is `gate` (default) or `effect`; `comment` is `always` (default), `on_failure` or
    `never`. Gate blocks dispatch in the waiting column until settlement; effect is detached.
- **Settlement and durability.** Outcomes map terminal workflow run states to the board vocabulary:
  `completed` -> `completed`, failed/closed indeterminate -> `failed`, `cancelled` -> `cancelled`,
  deadline/timeout -> `timeout`; waiting statuses are not outcomes. Settlement is idempotent, records
  `matchedRuleId`/`handledAt`, and a completed gate without a matching branch re-reconciles the card;
  failed, timeout and cancelled gates without a branch leave it blocked with
  `workflow gate <step> <outcome> has no matching workflow_settled branch; fix the rule or move the
  card`. Running gates report `workflow gate <step> is waiting to run in <status>; ...` / `still
  running in <status>; ...` / `awaiting its workflow_settled branch; ...`. The same script/workflow
  gate recognition applies to rule fire, reconcile, preview, redispatch, nudge, assign and edit.
  Row storage is `issue_workflow_runs` with snapshot/refs, idempotency key and one active gate step
  per card and step. Unlike detached scripts, workflow runs are durable: graceful shutdown and
  restart keep the workflow run alive, pending rows are not lost and running rows are reconciled
  against the workflow runtime. Moving the card out of the column cancels an active gate and drops
  stale results; archiving/deleting cancels active workflow steps for the card.
- **Triggers.** `{ type: "workflow_settled", step, outcomes, statusKey?, verdicts?, noVerdict? }`
  accepts `completed | failed | timeout | cancelled`, optional `statusKey` pinning the waiting
  column and mutually exclusive `verdicts`/`noVerdict`, mirroring `script_settled`.
- **API and UI.** `issue_get` returns top-level `workflowRuns` (limit 20) matching `scriptRuns`;
  `issue_list` and `IssuePublic` are not extended. `POST /api/orgs/:orgId/issues/:issueId/workflow-runs`
  starts a workflow from a card (`Run workflow` in the drawer: published workflow/version, JSON
  arguments, issue snapshot preview, related runs/results). `board_rule_save preview` returns
  `workflows` and synthetic `workflow_settled` events on the same engine; `board_flow_get` includes
  `workflows` (`step`, `ruleId`, `enabled`, `phase`, `workflowId`, `workflowVersion`,
  `workflowName?`, `verdicts`, `statusKey`, `branches`) and only for new constructs warns
  `workflow-dead-ref`, `workflow-duplicate-step`, `workflow-missing-branch` - old boards keep the
  exact same warnings. The rule/flow UI exposes the new trigger/action, workflow branches and
  warning copy/fixes.
- **Transfer v2.** A board without workflow constructs exports exactly the v1 document. A board with
  `run_workflow`/`workflow_settled` exports v2 (`BOARD_TRANSFER_VERSION_V2`) with embedded snapshots
  of the referenced published workflow versions; import reads v1 and v2, remaps `workflowId` through
  `mapping.workflows` (`existing` with optional `versionId`, or `create` from the snapshot) and
  reports missing workflow/agent references as import diagnostics. `ImportIssueBoardBodySchema`
  accepts optional `workflows`.
- **Workflow issue operations.** Workflow `issueOp` steps (`create`, `createMany`, `get`, `update`,
  `move`, `comment`, `attach`, `assign`, `wait`, `notify`) go through the existing issue use-cases
  via the `WorkflowIssueOperations` port: one writer, the usual permissions/audit checks, and
  idempotency keys for creates and notifications. `wait` polls card closure/finish state for
  `all`/`any` with a timeout.

## Handoff

A move by the card's own active run is a self-handoff:

- `issue_move` to another column is accepted. The target column's `status_entered` rules resolve the
  next owner and the status and assignee commit together.
- The active execution is marked `handoff`; `dispatch.state` is `handoff` and `dispatch.runId` is
  `null`.
- No second run starts while the old run lives. When the run settles, the execution is released and
  the current assignee is dispatched in the current column if that occupancy has no run. The
  reconciler never overrides an assignee.
- The agent ends the turn. It does not retry the move, wait for the next run, or pass
  `stopActiveRun` (`issue_move` has no such parameter).
- A move that would dispatch another agent while a run is active returns the active-execution
  conflict. To stop a run deliberately, `issue_assign` with `stopActiveRun: true`.
- Moving into a finished or cancelled column keeps its existing stop behavior: the active run is
  stopped and a `Run stopped` comment is posted; a run moving its own card into a finished column is
  exempt, a cancelled column stops it too.

## Manual boards

Boards without edges move nothing automatically: a dispatched run comments the result (and records a
verdict when its role owns one) and moves the card itself, or comments the blocker and leaves it. A
thread-only message is not board-visible. A board can mix both: edges where agents hand work on,
manual columns (CRM stages, human approval) elsewhere. The reconciler and the moved-card notices
listed below apply to them too; the uncovered-outcome notice does not, because no platform
transition is declared. Instead, an unmoved failed, budget-exhausted or cancelled run there posts
the hand-move notice with its message or closing report, a silent completed run gets the same
wording, and neither claims a missing rule.

## Declaring one edge

1. Read the board with `issue_board_list` (column keys, categories, existing rules) and a card in
   the source column with `issue_get` (`next.onSettle`).
2. Save the edge with `board_rule_save`:

   ```json
   {
     "boardId": "<boardId>",
     "name": "In review approved -> Done",
     "trigger": {
       "type": "run_settled",
       "statusKey": "in_review",
       "outcomes": ["completed"],
       "verdicts": ["approved"]
     },
     "conditions": [],
     "actions": [{ "type": "set_status", "statusKey": "done" }]
   }
   ```

   `statusKey` must exist on the board. `verdicts` is optional and narrows the edge to runs that
   recorded one of its tokens. Omit `ruleId` to create, pass it to edit; omitted fields keep their
   current values. `preview=true` with an `issueId` runs the real fire engine over the payload and
   writes nothing. A plain save returns `{ board, flow: { mode, warnings } }`, and
   `board_rule_delete` returns the same shape plus `deleted: true`: `flow` is the board's settle
   graph after the change (`mode` is `flow` or `manual`), and in `flow` mode the pipeline is ready
   only when `warnings` is empty; `script-dead-ref`, `script-duplicate-step` and `script-missing-branch` are reported on
   `manual` boards too. Read `flow.warnings` at the authoring moment, not only later.
3. Declare the target executor: an `assign` rule on the target column with a `status_entered`
   trigger. It runs inside the settle fire. A person assignee moves the card without a run.
4. Verify on the card: `issue_get.next.onSettle` lists the matching settle rules per outcome with
   `targetStatusKey` (the rule's first `set_status` target, `null` when the rule only re-assigns and
   the card stays in place), `verdicts` (`null` when the rule has no verdict filter) and the assignee
   each would set. Read `issue_board_list` for the rule's conditions and other actions.

Constraints that follow from the engine:

- `set_status` to the source column itself is a `status-repeat` stop: a same-column retry uses an
  assign-only edge for another agent or a `redispatch` action for the same agent, never
  `set_status`.
- Use conditions (`attempts`, `has_label`, …) to choose between a retry edge and an escalation
  edge, and add `stop` to the retry edge so the escalation rule does not also run.
- The target column's category decides the outcome: `started` starts a run, `backlog`,
  `finished` and `cancelled` only move the card.

## Authoring a flow

1. **Columns.** `issue_board_list` reads the current keys, categories, entry flag and rules. Add a
   missing column with `board_status` (action `add`):
   `{ "action": "add", "boardId": "<boardId>", "key": "in_review", "label": "In Review", "category": "started" }`.
   Only `started` columns start runs; `backlog`, `finished` and `cancelled` only hold or close cards.
   `board_status` with action `update` edits a column without changing its key.
2. **Column executor.** One `status_entered` rule with an `assign` action per started column that has
   an executor. The rule assigns an agent (a run starts on entry) or a person (ownership only).
3. **Edges.** One `run_settled` rule per outcome set and source column: `statusKey` is the source,
   `outcomes` the outcomes it handles, one `set_status` action to the target. One edge is one rule.
   - `completed` covers every normal end of a run, including a negative verdict; `failed` and
     `budget-exhausted` are crashes or budget exhaustion; `cancelled` fires only when listed.
   - A verdict-owning run records `approved`/`rejected`, `won`/`lost`, … and the edge branches on it:
     add `verdicts: ["approved"]` and `verdicts: ["rejected"]` as two edges from the same column, each
     with its own target. A rule without `verdicts` matches any verdict; outcomes and verdicts are
     ANDed.
   - A retry in the same column is an assign-only edge: `run_settled` with the column's `statusKey`
     and an `assign` action, no `set_status`. It starts a run only when it assigns an agent other
     than the one that settled. Assigning the same agent changes nothing; a same-agent retry is a
     `redispatch` action.
   - One target per source column and outcome: two enabled edges mapping one outcome to different
     targets, or one rule with two `set_status` actions, are `ambiguous-edge`. Disjoint `verdicts`
     lists never overlap, and neither do complementary `attempts` on the same scope (`lt N` against
     `gte N`, or an `eq` outside the other bound). Every other condition does not clear it — the
     projection reads declared targets, not runtime conditions. Assign-only retry edges are exempt.
   - A settle loop (a verdict sending the card back a stage) is intended but must be bounded: keep
     the return edge with `attempts` `lt N` and add an edge on the same trigger and verdict with
     `attempts` `gte N` to triage. Two such edges are complementary, so they do not raise
     `ambiguous-edge`; without the escape edge the loop is `unbounded-cycle`.
4. **Graph check.** `board_flow_get` with the board id. `mode: "flow"` means at least one enabled
   `run_settled` rule carries `set_status`; a retry-only or edge-less board is `manual` and carries
   no graph warnings, but still reports script warnings (`script-dead-ref`, `script-duplicate-step`, `script-missing-branch`).
   Fix its warnings in this order: `dead-ref`, `global-edge`, `dead-end`,
   `missing-executor`, `missing-outcome`, `ambiguous-edge`, `conflicting-assign`,
   `unbounded-cycle`, `script-dead-ref`, `script-duplicate-step`, `script-missing-branch`.

   | Warning | Meaning | Fix |
   |---|---|---|
   | `dead-ref` | The edge's source column (`fromStatusKey`) or target column (`toStatusKey`) no longer exists on the board, so the engine skips the rule at fire time. | Re-save the rule with existing keys (`board_rule_save` with `ruleId`: `trigger.statusKey` for the source, the `set_status` action for the target), or delete it (`board_rule_delete`, `confirm: true`). |
   | `global-edge` | An enabled edge carries no source column (`fromStatusKey: null`) and applies in every column where the card stayed. Message: `settle rule <ruleId> has no source column (global): it applies to a card in any column — pin it with statusKey to make the transition column-specific`. | Re-save it with `trigger.statusKey` = the source: `board_rule_save({ boardId, ruleId, trigger: { type: "run_settled", statusKey: "<source>", outcomes: [...] } })`; actions and conditions are kept. |
   | `dead-end` | A started column has an executor but no enabled settle edge of its own and no enabled global edge. Message: `started column <key> assigns an executor but declares no settle edge; when its run finishes the card stays there — add a run_settled rule with set_status or an assign-only retry rule`. | Add the missing edge, or change the column category with `board_status` (action `update`) if no run should leave it. A person-owned exit is an edge into a `backlog` column assigned to that person: it removes the warning and no run starts there. A `started` column whose exit is a human move keeps the warning. |
   | `missing-executor` | A started column has no enabled `status_entered` assign rule, so a card moved there starts no run. Reported instead of the `dead-end`/`missing-outcome` checks for that column. Message: `started column <key> has no assign rule; a card moved here will not start a run — add a status_entered assign rule`. | Add the executor rule (step 2), or change the column category with `board_status` (action `update`). |
   | `missing-outcome` | The column has an executor and at least one enabled settle edge, but some of the four outcomes (`completed`, `failed`, `budget-exhausted`, `cancelled`) appear in no edge; the message lists them. | Add a rule for each missing outcome, or an edge into a `backlog` column assigned to the person who handles it. An enabled global edge covers every column. A verdict-filtered edge covers an outcome only for runs that recorded one of its verdicts, so the audit can be clear while a verdict-less run strands. |
   | `ambiguous-edge` | One enabled rule declares several `set_status` targets, or two enabled non-retry edges map one source column and outcome to different targets; a global edge and a pinned edge on the same outcome are compared too, because a run in the pinned column matches both. Two edges whose `verdicts` lists are disjoint never overlap. Messages end with `keep one set_status per rule` or `keep one target per source and outcome`. | Keep one `set_status` per rule and one target per source and outcome: narrow one edge's `outcomes`, or delete the extra rule (`board_rule_delete`, `confirm: true`). |
   | `conflicting-assign` | Two or more enabled unconditional `status_entered` assign rules in one column; only the first by `position` applies. Message: `column <key> has <n> unconditional status_entered assign rules; only the first by position decides the executor — remove the extra rules or add conditions`. | Delete the extra rules (`board_rule_delete`, `confirm: true`) or add a distinguishing condition. |
   | `unbounded-cycle` | The `set_status` edges of enabled settle rules form a cycle and no edge leaving it carries an `attempts` condition. The card repeats the loop on every settle until the column run cap suppresses the next run and leaves it `blocked`; nothing else stops it. Message names the cycle and its internal rule ids. | Bound the loop at the repeated stage: keep the loop edge with `attempts` `lt N` and add an edge on the same trigger and verdict with `attempts` `gte N` to triage. The pair is complementary, so it raises no `ambiguous-edge`. |
5. **One-card test.** Create a card in the entry column, let the first run settle, and watch the card
   move with no `issue_move` from the agent: a verdict-owning run records `issue_verdict` and ends.
   If it stays, `issue_get` names the gap: no `next.onSettle` entry for the outcome means no edge; a
   `targetStatusKey: null` on the entry means an assign-only retry that keeps the card in place; a
   matching entry whose `verdicts` do not include the recorded verdict means the filter missed;
   `reason: completed-awaiting-transition` means no `set_status` edge matched;
   `reason: failed-no-rule` means the failure outcome is unhandled.

## Ready pipeline

A flow board is ready when every check below passes in order. The mechanics of each step are in
[Authoring a flow](#authoring-a-flow); this is the gate.

1. **Columns.** `issue_board_list` reads the keys, categories, entry flag and rules;
   `board_status` with action `add` / `update` creates and fixes them. Pass: only columns where an agent
   works are `started`, `backlog`/`finished`/`cancelled` hold or close cards, one entry column.
2. **One edge per source column and outcome.** `board_rule_save` with `run_settled`: `statusKey` =
   source, `outcomes`, one `set_status` action. Pass: one target per source column and outcome, no
   `ambiguous-edge` in `flow.warnings`.
3. **Executors.** `board_rule_save` with `status_entered` + `assign` on every started column. Pass:
   no `missing-executor`.
4. **Outcome coverage.** All four outcomes on every started column, or an assign-only retry edge
   that handles an outcome in place. A verdict-filtered edge covers an outcome only for runs that
   recorded one of its verdicts. Pass: no `missing-outcome`, no `dead-end`; because a preview of a
   verdict-filtered payload projects only its declared tokens, one preview without `verdicts` shows
   where a run that recorded none lands.
5. **Warnings after every write.** `board_rule_save` and `board_rule_delete` return
   `{ board, flow: { mode, warnings } }` (`deleted: true` on delete). Pass: an empty list.
6. **`board_flow_get` agrees.** Same `mode` and the same warnings, with `nodes` and `edges` showing
   the targets and `verdicts` you declared.
7. **Preview on a real card.** `board_rule_save` with `preview=true` and an `issueId` in the source
   column. Pass: `matchedRuleIds` includes the rule, `finalStatusKey` is the intended column,
   `skippedRules` does not name it as disabled or dead-ref, `dispatch` is the intended outlook.
8. **Visibility.** `board_watchdog_set` over the stall-prone columns, or an `automation_create` event
   subscription (no `addonId`/`kind`) on `platform:issues:execution-settled`. Pass: a stranded card
   surfaces without a board read.

A pipeline is not ready while any warning is non-empty. A `missing-outcome` or `dead-end` warning on
a started column is never cosmetic: the settle it names posts a notice, because no rule moves the
card and no assign-only retry edge holds it. A person-owned exit is an edge into a `backlog` column
assigned to that person — no run starts there, the warning disappears and the person keeps the card;
a `started` column whose exit is a human move keeps the warning. Keep only a warning no edge can
remove, and report it with the reason, so the hand-off carries the final warning list: empty, or each
remaining warning with why it is intentional. `mode: "manual"` carries no graph warnings, so steps 2–4 are
not audited there (script warnings still apply); that is a deliberate shape, not a pass.

## Business workflows

The mapping is mechanical: a column is a stage, an edge is the decision that leaves it, a verdict is
the judgement that decision reads, a trigger starts work in the stage.

| Business pattern | Columns | Edges | Judgement |
|---|---|---|---|
| Approval / quality review | work (`started`, coder), review (`started`, reviewer), done | `completed` work -> review; `completed` + `verdicts: ["approved"]` review -> done; `completed` + `verdicts: ["rejected"]` review -> work | the reviewer records `approved` or `rejected` |
| Staged delivery | design, build, verify (`started`, one executor each), done | `completed` per stage to the next; `failed`/`budget-exhausted` to a backlog column or an assign-only retry | none, unless a stage's judgement picks the next column, then a verdict and a filtered edge |
| CRM stages | lead, qualified (`started`), won (`finished`), lost (`cancelled`), retry (`backlog`) | `completed` lead -> qualified; `completed` + `won` -> won; `completed` + `lost` -> lost; `failed`/`budget-exhausted` -> retry | the closing run records `won` or `lost` |
| Waiting on a person | review or approval as `backlog` | none: the person moves the card | none: only a run records a verdict, so a human gate is a move |
| In-place rework | work (`started`) | assign-only retry edge to another agent for `failed`/`budget-exhausted` | none |

Two rules hold for every row:

- The stage's executor is a `status_entered` + `assign` rule on the column; the stage's exit is a
  `run_settled` + `set_status` edge pinned to it. A verdict picks between edges; it never moves the
  card by itself.
- A waiting column is `backlog` (no executor, no run, no warning for it) and is watched with
  `board_watchdog_set` over its key so the wait becomes visible. An agent executor there would start
  a run in a column that is supposed to wait.

## Examples

### Review loop

Columns: `in_progress` (started, Coder), `in_review` (started, Reviewer), `done` (finished), or a
merge-gate column for human approval.

| Rule | Trigger | Actions |
|---|---|---|
| Coder done -> review | `run_settled` (`in_progress`, `completed`) | `set_status` -> `in_review` |
| Review rejected -> work | `run_settled` (`in_review`, `completed`, `verdicts: ["rejected"]`) | `set_status` -> `in_progress` |
| Review approved -> done | `run_settled` (`in_review`, `completed`, `verdicts: ["approved"]`) | `set_status` -> `done` (or the merge-gate column) |
| Dispatch Coder | `status_entered` (`in_progress`) | `assign` -> Coder |
| Dispatch Reviewer | `status_entered` (`in_review`) | `assign` -> Reviewer |

The reviewer records the result and ends: `rejected` on blocking findings, `approved` on a pass. The
platform moves the card on settle through the matching verdict edge, and the work column's
`status_entered` rule starts the Coder again. The reviewer does not move the card; with no verdict
edge declared it moves the card itself and says why.

`failed` is not a review verdict: it means the review run crashed or ran out of budget, and the
verdict recorded before the failure is kept. Use a `failed` edge only as a crash/budget retry path.

Approval may still need the owner's merge decision: route `approved` to a merge-gate column where a
person merges, or record `approved` only after the merge when the reviewer owns it. The verdict edge
moves the card as soon as the run settles, so the target column decides whether a human merges first.

### Failure retry

Columns: `in_progress` (started, Coder), `blocked` (backlog), `done`.

| Position | Rule | Trigger | Conditions | Actions |
|---|---|---|---|---|
| 1 | Retry Coder | `run_settled` (`in_progress`, `failed`, `budget-exhausted`) | `attempts` (`scope` status, `lt` 3) | `redispatch`, `stop` |
| 2 | Escalate | `run_settled` (`in_progress`, `failed`, `budget-exhausted`) | — | `set_status` -> `blocked` |

The `stop` on the retry edge is what keeps the escalation edge from also moving the card.
`attempts` counts terminal runs from the execution journal for the current status; in-flight runs
never count. `blocked` is a backlog column: no run starts there, and a person fixes the cause and
moves the card back, which re-enters `in_progress` and dispatches the Coder again. Do not declare a
`blocked -> in_progress` edge without an attempt condition; it would loop.

### CRM

Columns: `lead` (started, qualification agent), `qualified` (started, closing agent), `won`
(finished), `retry` (backlog), `lost` (cancelled).

| Rule | Trigger | Actions |
|---|---|---|
| Qualified | `run_settled` (`lead`, `completed`) | `set_status` -> `qualified` |
| Deal won | `run_settled` (`qualified`, `completed`, `verdicts: ["won"]`) | `set_status` -> `won` |
| Deal lost | `run_settled` (`qualified`, `completed`, `verdicts: ["lost"]`) | `set_status` -> `lost` |
| Run crashed | `run_settled` (`lead`, `failed`, `budget-exhausted`) | `set_status` -> `retry` |
| Assign closer | `status_entered` (`qualified`) | `assign` -> closing agent |

The closing run records `won` or `lost`; the matching verdict edge moves the card to the won or lost
column. Loss is the verdict `lost`, not a manual move. `failed` and `budget-exhausted` mean a run
crashed or spent its budget — not "deal lost"; route them to a backlog column where a person retries
the run.

### Linear-like flow

Columns: `backlog` (backlog), `todo` (backlog), `in_progress` (started, Coder), `in_review`
(started, Reviewer), `done` (finished), `cancelled` (cancelled).

| Rule | Trigger | Actions |
|---|---|---|
| Start review | `run_settled` (`in_progress`, `completed`) | `set_status` -> `in_review` |
| Cancelled -> backlog | `run_settled` (`in_progress`, `cancelled`) | `set_status` -> `backlog` |
| Dispatch Coder | `status_entered` (`in_progress`) | `assign` -> Coder |
| Dispatch Reviewer | `status_entered` (`in_review`) | `assign` -> Reviewer |

Entering `in_progress` or `in_review` assigns the executor and starts the run. The coder's settle
hands the card to review; the reviewer records `rejected` or `approved` and the platform moves the
card through the matching verdict edge — back to `in_progress` for a rejected review, forward to
`done` or a merge-gate column for an approved one. The reviewer does not move the card itself when
that edge exists. Moving a card into `todo` or `backlog` never starts a run; a person or an agent
moves it out.

## Behavior changes

- A global `run_settled` rule (no `statusKey`) no longer fires when the card moved during the run.
  It still fires when the card stayed, so existing boards keep their global rules for the
  unmoved case; a global rule can no longer act on a card that left the column mid-run.
- The reconciler dispatches the current assignee in a started column when no run belongs to that
  occupancy. This includes cards moved by a person after the upgrade: a settled run from before the
  move no longer blocks the dispatch. An existing card in a started column with an agent assignee
  and no run in its current occupancy can therefore start a run — and spend budget — on the first
  reconcile sweep after the upgrade.
- A move by the card's own active run no longer releases and re-reserves the execution; it marks
  `handoff` and defers the next run until settle.
- A completed `Host notice` for a covered outcome is posted only for a silent completion (no comment
  after the run started, no card move, no active execution). A run that commented or was moved by an
  edge gets no completed notice.
- An outcome that no enabled settle rule covers (column, outcome and verdict) now posts the
  uncovered-outcome notice on a `flow` board, naming the column and the fix, even when the run
  commented and would otherwise look silent. A `manual` board posts no such notice. Before, that
  card stranded with no notice at all.
- A failed, budget-exhausted or cancelled `Host notice` for a covered outcome is posted only while
  the card still sits in the column the run was requested for. When an edge or a person already moved
  the card, no notice claims it stayed in place.
- A settle edge that moves the card into a started column where no run becomes active posts an
  actionable notice naming the column and the cause (no assign rule, run cap reached, open
  blockers). The "card stays in place" notice keeps applying to an unmoved card.
- Boards without edges still move nothing automatically, but the reconciler and host-notice
  behavior above applies to them as well.
- With a concurrency limit configured, a card run that exceeds it is created as `waiting` with reason
  code `capacity` and starts when a slot frees; a retry over a full limit is refused instead of
  queued; with no limits set the behavior is unchanged.

## Reading the flow

`board_flow_get({ boardId })` is read-only: it projects the board list (`listBoards`) on every call
and stores nothing. An unknown board is refused with a pointer to `issue_board_list`; an archived
board is refused until `board` action `archive` with `archived=false` restores it. The response carries
`boardId`, `maxConcurrentRuns` (the board concurrency limit, `null` when unset) and six fields.

- `mode`: `flow` when `declaresSettledTransitions` holds — at least one enabled `run_settled` rule
  carries `set_status`, so the platform moves the card on settle — otherwise `manual`. A board with
  only an assign-only retry rule, or no settle rule, is `manual` and carries no graph warnings
  (script warnings still apply).
- `nodes`: the columns in `order` — `statusKey`, `label`, `category`, `entry`,
  `maxRunsPerStatus` (column override; `null` means the board default), `maxConcurrentRuns` (column
  concurrency limit, `null` when unset) and `assignTarget` (the raw, unresolved target of the first
  enabled `status_entered` assign rule by position on that column, `null` when the column has no
  executor).
- `edges`: every `run_settled` rule that moves or re-runs a card, disabled rules included with
  `enabled: false`. A rule with `set_status` yields one edge per target; an assign-only rule yields
  one retry edge. Fields: `kind` (`run_settled`), `fromStatusKey` (`null` for a global legacy rule),
  `outcomes`, `toStatusKey` (`null` exactly on a retry edge, otherwise the target column),
  `assignTarget`, `conditions`, `ruleId`, `enabled`, `retry`, `verdicts` (`null` when the edge has no
  verdict filter, otherwise the declared tokens).
- `scripts`: every `run_script` action as a script step: `step`, `ruleId`, `enabled`, `phase`,
  `command`, `verdicts`, `statusKey` (`null` when no `script_settled` trigger pins the step) and
  `branches` (the `script_settled` rules matching the step, with `ruleId`, `enabled`, `outcomes`,
  `verdicts|null`, `noVerdict`, `fromStatusKey`, `toStatusKey`, `assignTarget`).
- `workflows`: every `run_workflow` action with its step, rule, phase, workflow reference,
  verdicts, source/waiting column and matching `workflow_settled` branches.
- `warnings`: `dead-ref`, `global-edge`, `ambiguous-edge`, `dead-end`, `missing-executor`,
  `missing-outcome`, `conflicting-assign`, `unbounded-cycle`, `script-dead-ref`,
  `script-duplicate-step`, `script-missing-branch`, and only for new workflow constructs
  `workflow-dead-ref`, `workflow-duplicate-step`, `workflow-missing-branch`; the graph warnings are emitted only in `flow`
  mode while the script warnings are emitted on every board, each with `kind`, an actionable
  `message` and its subject (`statusKey`, `ruleId`/`ruleIds`, `missingOutcomes`, `missingStatusKeys`,
  `targetStatusKeys`, `toStatusKey`, `statusKeys`, `step`). `script-dead-ref` is a `script_settled`
  step no enabled `run_script` action declares; `script-duplicate-step` is a step declared by two or
  more enabled `run_script` rules; `script-missing-branch` is an enabled gate `run_script` step with
  no enabled `script_settled` rule for that step.
  `dead-ref` means an edge's source or target column no longer exists, so the engine skips the rule
  at fire time. `ambiguous-edge` also compares a global edge with a pinned edge on the same
  outcome; two edges whose `verdicts` lists are disjoint never overlap, and neither do
  complementary `attempts` bounds on one scope. `dead-end` and `missing-outcome` count an enabled
  global edge as an outgoing edge for every started column. `unbounded-cycle` means a settle loop
  has no attempt-bounded exit, so only the column run cap can stop it. The
  [authoring checklist](#authoring-a-flow) maps each code to its fix, and
  [Ready pipeline](#ready-pipeline) is the pass gate.

Other inspectors:

- `board_rule_save` and `board_rule_delete` response `flow`: the same `{ mode, warnings }` audit at
  the authoring moment, so a save shows its own gap without another call.
- `issue_board_list`: columns with categories, concurrency limits and all rules; the board carries its
  own `maxConcurrentRuns`.
- `issue_get.next.onSettle`: the settle rules that match the card's current column, per outcome,
  with `targetStatusKey` (the rule's first `set_status` target, `null` when the rule only re-assigns
  and the card stays in place), `verdicts` (`null` when the rule has no verdict filter) and the
  assignee each would set. Read the rule in `issue_board_list` for its conditions and other actions.
- `issue_get.lastRun.verdict` and `issue_list` row `lastRun.verdict`: what the settled run recorded,
  `null` when none.
- `board_rule_save preview=true` with an `issueId`: the same engine and dispatch preflight without
  writing; a verdict-filtered rule is evaluated once per outcome × verdict in a single projection,
  so branches that cannot co-occur in one run may both appear, while `matchedRuleIds` for the
  previewed rule is exact. An unsaved rule is identified in `matchedRuleIds` and `scripts[].ruleId`
  by the stable preview-only id `00000000-0000-4000-8000-000000000000` (top-level `ruleId` stays
  null). `dispatch` reports `waiting` for a resolved gate script even without an assignee, `blocked`
  when a gate already blocks the card in its current column even if the payload also has a gate
  script, ignores the old column's gate when previewing a move elsewhere, and `none` when no agent
  would be assigned.
- `issue_move` result `ruleTrace`: matched, skipped and dead-reference rules.
- `issue_get.reason`: `completed-awaiting-transition` names a completed run that left the card in
  place; `failed-no-rule` names a failed run that no rule handled.
