---
title: "Budgets and limits"
order: 7
description: "Per-run step, token, and time budgets, daily USD caps, warning and extension behavior, and concurrency limits."
---

## Steps

**Max steps** (`budget.maxSteps`) is a hard cap on graph node executions in one run. The start node counts; a ReAct turn normally spends two graph steps (`think` and `act`). Blank means no step cap inside a stored budget object that has other fields; however, when `budgetJson` is null or absent (for example every limit left blank in a new dialog), the runtime falls back to `{ "maxSteps": 50, "policy": "ask" }`. A delegate gets `policy: "error"` forced.

Cycles require a step or deadline cap: `graph has cycle but no budget.maxSteps/deadlineMs`; the default ReAct graph is cyclic, so it always has the default `maxSteps: 50`.

## Tokens

**Max tokens** (`budget.maxTokens`) caps combined input and output tokens for one run. Blank means no token cap. When the limit is reached, the run follows the same stop policy as steps.

## Deadline

**Deadline, sec** in the dialog maps to `budget.deadlineMs` (`seconds × 1000`). It is a wall-clock limit measured from run start (`startedAt + deadlineMs`). Blank means no deadline. Extensions move the deadline by the granted amount (from the current effective deadline or now, whichever is later).

## Daily cost

**Daily USD** is stored on the agent record as `budgetUsdDaily`, separate from the per-run `budgetJson`. It caps the agent's spend per local calendar day in the organization's configured timezone (default `UTC` when unset/invalid). Blank or a value `<= 0` means no cap.

- Before a run is dispatched, the server sums the agent's model spend for the local day and rejects the run if spend is already at or above the limit, recording a 100% budget mark (`agent_day` scope).
- The rejection is a daily-budget error, not a budget extension prompt: per-run extensions cannot raise the daily USD cap.
- The organization also has an organization daily budget scope (`org_day`); the usage helpers check the organization limit before the agent limit when invoked.

Agent `budgetUsdDaily` is owner-only in the `agents_manage` tool (changes go through the project UI or API); `agent_change_set` accepts the per-run `budget` object.

## Warnings and extensions

The **On limit** fields configure what happens when a per-run limit is reached:

| Field | Config key | Default | Behavior |
| --- | --- | --- | --- |
| When a limit is hit | `policy` | `ask` | `ask` pauses the run and asks the user to extend or stop; `error` fails the run immediately. Delegates always run as `error` because they have no interactive user. |
| Warn at steps left | `warnAtSteps` | `3` | Runtime warning when this many steps remain; blank disables. |
| Extend by, % | `extendDefaultPct` | `25` | Default extension when the user approves: `max(1, ceil(limit × pct / 100))`. For steps, the default also has a floor of `warnAtSteps + 2` when the total limit is large enough, so the run does not immediately re-enter the warning zone. |
| On exhaustion | `closeOnExhaustion` | `false` | **Report** (`true`) closes the run with a final summary; **Park** (`false`) leaves it waiting. |

Warnings are injected into the model as runtime budget notes. Step warnings fire when `stepsLeft <= warnAtSteps` (`soon`, or `last` when `stepsLeft <= 1`). Token and time warnings fire by ratio: below 20% left → `soon`, at or below 5% → `last`. The agent also receives a policy note explaining the configured budget and whether it can be extended.

When an `ask` budget runs out, the run parks and the thread shows **Budget limit reached** with `used X of Y` in steps, tokens, or minutes; **Extend by** is prefilled from `extendDefaultPct` (converted to whole minutes for deadlines) and must be at least 1. **Continue** resumes with the extension (`budget.extended`); **Stop** cancels the run. The UI allows changing the amount before continuing.

On a hard limit (`policy: "error"`, or a delegate), the run stops. A run dispatched from an issue card with a hard budget spends one final toolless step writing a closing report before settling with status `budget_exceeded`; a sandboxed child likewise gets a toolless closing step when it can still compose one. For an `agents_spawn` child the settle report carries the closing body, which may be truncated; read the full transcript with `agents_spawn` action `history` and `threadId`. For an in-thread background child the settle report can include the budget line (`kind`, `limit`, `used`, whether the closing report was composed), usage, and the closing report, and `agents_run` action `status` returns `quota`, `budget`, `usage`, and `toolUse`. If the child died before composing a report, output is null and `closingStep` is false.

## Run caps and concurrency

Per-run budget and run concurrency are separate controls:

- **Concurrent runs** (`config.maxConcurrentRuns` in the Execution pane) limits how many runs of this agent execute at the same time, including chat runs. Blank means unlimited; the value must be a positive integer.
- Admission checks `maxConcurrentRuns` together with organization, board, and board-column run caps. A run over a cap is queued, not failed, with a reason naming the busy scope and queue position; see [Execution and placement](/agents/execution/).
- Spawned children have independent budgets. The current `agents_spawn` tool uses the target agent's definition; each spawned child is bounded by its target budget and is not given an interactive user. Graph `control:spawn` calls require a per-call `budget.maxSteps` (tokens, deadlines, and policy are rejected on spawn calls) and a `workspace`, and they do not inherit or split the parent's budget. The Limits pane notes: "Token and deadline limits configured on a child agent still apply to its runs; child budgets are independent of this agent's budget."
- Deleting or budgeting is not retroactive: a change to an agent's budget applies to runs that start after the save.

See also [Limits reference](/reference/limits/) for organization-level run and model caps.
