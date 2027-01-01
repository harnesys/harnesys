# Unattended pipelines from a business process

> New work uses the unified action tools (`issue`, `issue_write`, `issue_edit`, `issue_dispatch`, `issue_links`, `issue_board`, `issue_board_rules`) in [tools.md](tools.md); the legacy
> tool names in this file remain supported aliases with the same results.

A process that runs without a person has five parts: stages that hand work on, a gate where a
judgement picks the next stage, failure roads, escalating timers, and external systems at the edges.
Each settle starts the next stage, every failure has a road, and the board column is the truth.

## The model in six rules

| Rule | What it means |
|---|---|
| Column is a stage | A `started` column is one stage with one executor; `backlog`, `finished` and `cancelled` columns hold or close cards. |
| A run belongs to its requested column | The run that starts in a column is a run of that stage, whatever the agent's role is called. |
| Every settle fires that column's rules only | The trigger reads the run's column, not the agent, so rules pinned to another column never match. |
| Moving your own card is a self-handoff | The run ends as `handoff` and no edge fires, because the card left its column (stale settle). |
| A verdict is the business result | Outcomes are the four terminal run states; a judgement is a verdict, and an edge filtered by `verdicts` or `noVerdict` branches on it. |
| Open blockers stop agent starts | On entry and on settle, the card may move and change owner, but no run starts until the blocking card is finished, cancelled or archived. |

## Stage kinds

| Stage kind | Declares the executor | What leaves the stage | All four outcomes |
|---|---|---|---|
| Entry column | `status_entered` + `assign`, with the `no_open_blockers` guard set to `block` | the run's own settle edges | `completed` to the first production column; `failed`, `budget-exhausted`, `cancelled` to triage |
| Production node | its own `status_entered` + `assign`, and the settle edge into it carries the same `assign` | `run_settled` + `set_status` + `assign` | `completed` to the next stage or gate; the three failure outcomes to triage |
| Gate | its own `status_entered` + `assign`, and the settle edge into it carries the same `assign`; the run records a verdict | verdict edges plus one `noVerdict` branch | `completed` and `budget-exhausted` on every branch; `failed`, `cancelled` to triage |
| Triage column | its own `status_entered` + `assign` for the diagnosing agent | its own exit for each run outcome; a failure edge back into triage repeats the status and is blocked, so route triage failures to `notify`, a label, or a person-owned column | a `completed` exit plus the three failure exits, each to a different road |
| Terminal columns | none, no run starts there | nothing | not applicable, a card here is closed |

## Corrected patterns

Each JSON is a `board_rule_save` argument; `boardId` is omitted for width.

### Executor of the next stage

`run_settled` with `set_status` and `assign`. One rule names the target and who works there. The
started target also keeps its own `status_entered` + `assign` with the same actor: the audit reads the
executor there and a hand move must start the stage. If it names a different actor, the stage runs
with two executors: on settle the edge's `assign` wins and the entry rule is skipped as
`assignment-taken`, while a hand move gets the entry actor. The handoff is the settle edge.

```json
{ "trigger": { "type": "run_settled", "statusKey": "build", "outcomes": ["completed"] }, "conditions": [],
  "actions": [{ "type": "set_status", "statusKey": "verify" }, { "type": "assign", "target": { "kind": "actor", "actorId": "<verifierActorId>" } }] }
```

### Retry in place

An `assign` in a started column starts a run even for the agent that just settled, so the retry needs
no move; `attempts` stops the loop before it walks the column to its cap.

```json
{ "trigger": { "type": "run_settled", "statusKey": "build", "outcomes": ["failed", "budget-exhausted"] },
  "conditions": [{ "type": "attempts", "scope": "status", "op": "lt", "value": 3 }],
  "actions": [{ "type": "assign", "target": { "kind": "actor", "actorId": "<builderActorId>" } }] }
```

### Ping without a run

`notify` tells someone without producing work: the owner does not change and no run starts. Assigning
a person changes the owner and starts nothing; assigning an agent starts a run of the stage.

```json
{ "trigger": { "type": "run_settled", "statusKey": "build", "outcomes": ["completed"] }, "conditions": [],
  "actions": [{ "type": "notify", "targets": [{ "targetKind": "department-lead", "departmentId": "<unitId>" }], "text": "Build finished, card waits for sign-off" }] }
```

### Silent completion at a gate

A verdict branch covers only runs that recorded one of its tokens, so a reviewer that ends without a
verdict strands the card. The `noVerdict` branch below catches it; three rules, one per branch.

```json
{ "trigger": { "type": "run_settled", "statusKey": "review", "outcomes": ["completed", "budget-exhausted"], "verdicts": ["approved"] }, "conditions": [], "actions": [{ "type": "set_status", "statusKey": "done" }] }
{ "trigger": { "type": "run_settled", "statusKey": "review", "outcomes": ["completed", "budget-exhausted"], "verdicts": ["rejected"] }, "conditions": [], "actions": [{ "type": "set_status", "statusKey": "build" }] }
{ "trigger": { "type": "run_settled", "statusKey": "review", "outcomes": ["completed", "budget-exhausted"], "noVerdict": true }, "conditions": [], "actions": [{ "type": "set_status", "statusKey": "triage" }] }
```

### Bound a gate loop

A rejection that returns the card to an earlier stage is a loop: the card runs the stage again,
fails the same review, and returns. The loop is intended, but only while the input can change; an
unchanged input repeats it until the run cap stops the column as `blocked`. Two edges on the same
trigger and verdict, split by complementary `attempts` on the same scope, bound it; the pair is not
`ambiguous-edge`.

```json
{ "trigger": { "type": "run_settled", "statusKey": "review", "outcomes": ["completed", "budget-exhausted"], "verdicts": ["rejected"] }, "conditions": [{ "type": "attempts", "scope": "status", "op": "lt", "value": 3 }], "actions": [{ "type": "set_status", "statusKey": "build" }] }
{ "trigger": { "type": "run_settled", "statusKey": "review", "outcomes": ["completed", "budget-exhausted"], "verdicts": ["rejected"] }, "conditions": [{ "type": "attempts", "scope": "status", "op": "gte", "value": 3 }], "actions": [{ "type": "set_status", "statusKey": "triage" }] }
```

`attempts` with `scope: "status"` counts terminal agent executions and settled rule-driven workflow step/gate runs whose requested column is the current one, so
`gte 3` lets the third review run leave for triage. Without the escape edge `board_flow_get` reports
`unbounded-cycle`.

### A stage that cannot do the work

`completed` means the run ended normally, not that the work exists: an agent that finds no brief, no
source or no artifact still ends `completed`, and the success edge carries the card forward. A
production stage that cannot produce its output records a verdict instead (`blocked`, `needs_input`,
`nothing_to_do`) and the board routes that token to triage, exactly like a review branch.

```json
{ "trigger": { "type": "run_settled", "statusKey": "build", "outcomes": ["completed", "budget-exhausted"], "verdicts": ["blocked", "needs_input"] }, "conditions": [], "actions": [{ "type": "set_status", "statusKey": "triage" }] }
```

The agent instruction says it plainly: write the artifact or record the verdict with the missing
input named; do not end silently.

### A stuck stage

An `assign` from the watchdog starts a run of the production stage, and its settle fires that
stage's success edge. Move it into triage instead; notify before `set_status`, which re-anchors.

```json
{ "boardId": "<boardId>", "statuses": ["build"], "steps": [
  { "afterMinutes": 60, "target": { "kind": "department-lead", "departmentId": "<unitId>" }, "action": { "kind": "notify" } },
  { "afterMinutes": 120, "target": { "kind": "department-lead", "departmentId": "<unitId>" }, "action": { "kind": "set_status", "statusKey": "triage" } }] }
```

### Failure roads

One edge per production column for the three non-delivery outcomes into triage; `cancelled` fires
only when listed, and a verdict never replaces the outcome. A retry edge for `failed` or
`budget-exhausted` matches the same settle, so the card can move to triage while the retry assignment
is applied: when a retry edge covers an outcome, the triage edge for it carries the complementary
`attempts` (`op: "gte"`, the retry's `value`), or the column declares only one of the two.

```json
{ "trigger": { "type": "run_settled", "statusKey": "build", "outcomes": ["failed", "budget-exhausted"] }, "conditions": [{ "type": "attempts", "scope": "status", "op": "gte", "value": 3 }], "actions": [{ "type": "set_status", "statusKey": "triage" }] }
{ "trigger": { "type": "run_settled", "statusKey": "build", "outcomes": ["cancelled"] }, "conditions": [], "actions": [{ "type": "set_status", "statusKey": "triage" }] }
```

### Waves

`issue_dependency` with `blocks` between wave cards. A blocker counts as closed only when its card
sits in a finished or cancelled column or is archived; a comment or a close on a card still in a
started column releases nothing. The dependent starts on the next reconciler pass, not instantly.
A dependent with an open blocker is waiting, not stuck: the status watchdog skips it, and its SLA
anchor restarts at the close of the last blocker, so a long wave wait does not push the card to
triage on release.

```json
{ "issueId": "<wave2CardId>", "action": "add", "dependsOnIssueId": "<wave1CardId>", "type": "blocks" }
```

### External publishing

The API add-on supplies the operations and grants them per agent; a write call runs autonomously, a delete waits for approval.

| Step | Tool | Runs unattended |
|---|---|---|
| Find operations | `api_list` | yes |
| Read the request contract | `api_docs` | yes |
| Read current state | `api_get` | yes |
| Create | `api_post` | yes |
| Update | `api_put` | yes |
| Delete | `api_delete` | no, waits for approval |

## Why assigning the lead in place is wrong

A run in a production column is a run of that stage, so its settle fires the stage success edge and
the card advances on the lead's run whatever the agent was asked to do. Triage needs its own road.

## Acceptance checklist

| Check | Pass |
|---|---|
| Warning audit | `flow.warnings` is empty after every rule save and delete. |
| Edge preview | `board_rule_save preview=true` on a real card in the source column, once per edge. |
| Branch preview | Read `board_flow_get` `nodes[].outcomes` per column first: every started column needs `ruleIds` for each of the four outcomes, and a gate whose edges are verdict-filtered needs `outcomes[].unfiltered` or `outcomes[].noVerdict`, with `outcomes[].verdicts` naming the tokens in play. Then preview each branch on its own: an outcome with `ruleIds` still strands the runs whose branch no edge covers. |
| One canonical card | It walks entry to terminal with no `issue_move` and no manual action, and each `fireTrail` entry names the edge `ruleId` with reason `rule`. |
| Silent completion | A gate run that records no verdict still leaves the gate through the `noVerdict` branch. |
| Loop bound | A gate rejecting the same input leaves for triage at the `attempts` bound; `board_flow_get` shows no `unbounded-cycle`. |
| Empty stage | A stage that cannot produce its output records its verdict and lands in triage instead of advancing on `completed`. |
| Blocker release | A dependent card starts after its blocking card lands in a finished or cancelled column, on the next pass. |
| Stuck stage | A card left past the timer reaches triage and the lead is notified. |

## Misfits

| Misfit | What actually happens | Instead |
|---|---|---|
| Assign an agent on settle as a ping | A run of this stage starts, and its settle fires this stage's success edge | `notify` |
| Re-assign the same owner on settle to keep the card | A retry in place: the agent runs again in the column | leave the owner, or `notify` |
| `set_status` back into the same column | The repeat is blocked and the card does not move | an assign-only settle edge in the same column |
| A lead or QA run inside a production column | Its settle fires the production success edge and the card advances on it | a triage or gate column with its own executor |
| A production stage that ends `completed` without its output | The success edge advances the card and the next stage inherits nothing | the agent records a `blocked`/`needs_input` verdict and a verdict edge sends the card to triage |
| A gate agent without read access to the artifact | It cannot verify the output, so it rejects on every run and the loop repeats | grant read tools to the gate agent, or gate on the run report only |
| A verdict token listed as an outcome | No run ends with `approved` as an outcome, so the edge never fires | `verdicts: ["approved"]` |
| A dependency on a card that is done but still in a started column | The blocker stays open and the dependent never starts | move the blocker into a finished or cancelled column |

## Translation worksheet

| Question | What the answer becomes |
|---|---|
| What are the stages, and what declares each stage's executor? | columns and categories, one entry column, one settle edge per boundary with `assign` |
| Where does a judgement decide the next stage? | a gate column, one verdict token per outcome, one verdict edge per token plus a `noVerdict` branch |
| Where do failures go? | one edge per production column for `failed`, `budget-exhausted`, `cancelled` into triage |
| What timers escalate, and to whom? | one watchdog ladder per production column, notify before `set_status`, targets by unit or actor |
| Which external systems need granted operations? | the publishing stage's grant list, read-only first, delete only with approval |
