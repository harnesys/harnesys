---
title: "Agents and runs"
order: 3
description: "Diagnose runs that fail before starting, runs stuck in waiting or needs_input, tool failures, compaction limits, and budget exhaustion."
---

# Agents and runs

A run progresses through `queued`, `running`, `needs_input` / `waiting`, and terminal `completed`, `failed`, `cancelled`, or `dead_lettered` states. The thread status bar and transcript show run status, the pending ask/approval prompt, and the failure message. Full lifecycle semantics are in [Runs](/threads/runs/); budget and concurrency controls are in [Budgets and limits](/agents/limits/) and [Execution and placement](/agents/execution/).

## Run fails to start

The send request is rejected or accepted as `stored`/`waiting` depending on the check that trips:

| Message / result | Cause | Fix |
| --- | --- | --- |
| An error event with `send_failed` and the message, or HTTP 409 with `pendingAskId` / `runId` | The thread already has an active run or a parked ask. The WebUI queues the message while busy; a raw API call gets the conflict. | Answer or cancel the pending ask/run, or wait for it to finish. The UI's queued message sends after the active run ends. |
| `Agent <name> is <status>; reactivate it or pick another agent in thread settings.` | Thread member agent is not `active`. | Reactivate the agent or change the thread member/agent. |
| `Agent <name> is archived or deleted; reactivate it or pick another agent in thread settings.` | Agent record is archived or gone. | Restore/select another agent. |
| `agent not found for thread` | Agent was deleted after the thread was created. | Recreate/select an agent. |
| `agent has no default graph model; set a model on the graph default node` | The agent's graph primary model is missing. | Pick a model on the primary node in **Agent config → Graph**; see [Models and context](/agents/context/). |
| `model_unresolved` / failed with `model not resolved` | Node model ref does not resolve to an enabled provider and model. | Fix the model in **Settings → Providers**, re-enable the provider, or choose another model. |
| `model <name> has no context window set; set it in project settings or on the node model generation` | Chat model lacks `context_length` and no `contextWindowTokens` override is set. | Add the context window to the model metadata in the provider catalog or set `generation.contextWindowTokens` on the node. |
| `Daily budget exceeded for agent <id>: spent $X of $Y on <day>` or `Daily org budget exceeded for org <id>: ...` | Agent `budgetUsdDaily` or org daily budget is reached in the org timezone. | Wait for the next local day or raise the daily USD cap; per-run budget extensions cannot raise daily USD caps. |
| `execution profile not found: <id>` | Thread/agent/issue profile default points at a deleted profile. | Pick an existing profile in the thread/agent settings or **Settings → Execution**. |
| `a direct thread needs two different people`, `a <kind> thread requires an agent`, `a <kind> thread has exactly one runtime agent`, `issueId requires kind "issue"` | Invalid thread creation/update payload. | Fix the thread fields. |
| Accepted with `status: "waiting"` | No eligible host/profile or a run capacity cap; the message is stored and the run waits in the placement queue. | See [Stuck runs](#stuck-runs). |
| `pending_ask` / retry refused: `run has pending ask: <runId>` | Retrying a run parked on a question. | Answer or reject the ask first. |
| Retry refused: `retry refused, nothing started: <scope> <label> holds <n> of <m> runs. A retry cannot queue itself — wait for a slot to free, or use issue_nudge to queue a fresh run.` | The scope (column, board, agent, or organization) is at its concurrent-run cap. | Wait for a slot or start a fresh run instead of retrying. |
| `run target unavailable` failed immediately | A queued run's target could not be resolved when claimed. | Check the thread still exists and its agent/profile are valid. |
| `thread profile is locked after the first run` | Attempt to change execution profile on a thread that already has runs. | Create a new thread or change the agent's default profile before the first run. |

Requested skills are also validated: `skills require text or attachments` (Zod), and unknown/ungranted skill names fail with the skill validation message before a run starts. Workspace errors such as `workspace subpath must be relative: <path>` or `workspace subpath escapes the workspace root: <path>` come from invalid workspace refs.

## Stuck runs

First identify what the run is parked on:

- **Status `queued` / `waiting`** — waiting for capacity or placement. The thread status bar shows **Run is waiting for placement** and `activeRun.waitingForProfileId` identifies the profile; the run's waiting event records `waiting for profile <id>`. Open **Settings → Execution → profile → Waiting runs** to see each queued run's `lastReason`, wait age, and candidate eligibility (`<eligible>/<total> eligible`, ineligible nodes listed with reasons). Reasons come from one of:
  - Capacity: `queued: <usage> of <limit> runs busy in <scope> <label>, position <position> in the waiting queue` (scopes: board column, board, agent, organization). Free a run, raise the cap in **Settings → Limits** or the agent's `maxConcurrentRuns`, or cancel queued runs.
  - Placement reasons: `source-on-ssh-host: source "<name>" lives on an SSH host. Make the host a fleet node to enable agent runs.`; `host-bound source "<name>" on <node> is outside profile <profile>...`; `profile <profile> has no member nodes`; `no profile node has required sources ready`; `no eligible online nodes in profile <profile>`. Candidate exclusions name `not-in-profile`, `offline`, `draining`, `source-not-ready`, and `docker_missing`.
  - Inspect the queue under **Settings → Execution → profile → placement queue**, and host status under **Settings → Hosts**. See [Hosts and fleet](/troubleshooting/fleet/) and [Execution](/agents/execution/).
- **Status `needs_input`** — parked on a human ask, tool/file/grant approval, or budget extension. Answer it in the composer prompt (**HitlPrompt**) or the **Inbox**; see [Permissions and approvals](/troubleshooting/approvals/). Unclaimed approvals auto-deny after 10 minutes and the run continues without them; a still-parked run with an old ask needs a decision or **Stop run**.
- **Status `running` with no progress** — check the model phase watchdog, stream idle timeout, lease recovery, or worker lease:
  - The model-phase watchdog arms only after the provider stream starts and resets on every chunk. With no activity for `stallTimeoutMs` (default 120 seconds) it aborts the attempt, emits a `model.retry` event (`stalled` when no output had arrived, `lost_reply` after output), and restarts up to `stallMaxRestarts` (default 5, max 5). When restarts are exhausted the run fails with `model call <reason> after N restarts (no activity for <s>s during the active model phase)` / code `model_stalled`. Waiting on a quota lease, tool, approval, or durable wait does not arm this watchdog.
  - The provider stream is also bounded by `streamIdleTimeoutMs` (placeholder/default 300000 ms); see [Models and context](/agents/context/).
  - The local executor claims a run with a 15-second lease, renews it while executing, and reaps stale `running` runs every 5 seconds. If the same host instance lost the lease, it requeues the run with `local executor lost its lease; run requeued` and fails non-terminal children with `parent run resumed`; another dead instance's stale run fails with `orphaned run: lease expired without completion` and children with `parent run reaped`. At startup recovery, orphaned root runs are requeued, unless a newer active run exists, in which case they fail with `superseded by newer run`.
  - On a fleet worker, the relay claim lease is 900 seconds. A run whose worker stops reporting events is reaped with `worker lease expired; history is preserved` and code `worker_lease_expired`.
  - Repeated identical tool calls trigger the loop guard: `tool "<name>" was called with identical arguments N times in a row` (`loop_exceeded`), and repeated identical failures also stop the run. Stop the run, inspect the repeated call and its error, and adjust instructions or policy.
- **Status `failed`** — read the `run.failed` message in the transcript. Provider errors are shown as `Provider error (status, provider): <cause>. <hint>` and carry codes `provider_rate_limited`, `provider_unavailable`, `provider_unauthorized`, or `provider_error`; see [Models and providers](/troubleshooting/models/).
- **Orphaned children** — a child run whose parent is missing or terminal is failed with `parent run is missing`, `parent run is terminal`, or `parent run is <status>` (code `restart_orphaned` on the recovery report).

Actions: **Stop** in the composer or run status bar cancels the run; **Restart** stops and retries; **Retry** from a failed run rechecks capacity and can be refused (message above). If cancellation does not reach a worker, the server logs `worker cancellation delivery failed` and later lease expiry fails the run; retry after the worker is back.

## Tool errors

Tool failures appear in the transcript as tool results with `isError: true` and in the `tool.skipped` / run failure events.

- **Tool not found** — `tool not found <name>; did you mean: ...` when the name is unknown. If the tool exists but is unavailable for this agent, the message explains why:
  - deferred: `tool not found <name>: it is deferred, not missing. Call load_tools with the exact name first, then call it.`
  - not granted / owner-disabled: `... it is not available for this agent; ask the owner if the task needs it. Do not report a bug, retry, or work around it.`
  - runtime unavailable: `... it is unavailable at runtime because the host/fleet does not provide it.`
  - permission denied: `... the permission policy denies it for this run. Do not retry or work around it; the owner or user must change the policy.`
  - misconfigured: `... its configuration value is invalid. Ask the owner to correct it in the project UI; do not retry or work around it.`
  - mode/allowlist/disallowedTools/disabledTools/name collision causes are appended with the specific exclusion, e.g. `excluded by mode "<id>": ...` or `collides with another tool (...)`. Fix the agent's tools/mode/pack settings; see [Permissions and approvals](/troubleshooting/approvals/#tool-denied) and [Tool permissions](/tools/permissions/).
- **User/permission denial** — a denied approval produces `denied by user` or `rejected by user` (plus the note if given) and `skipped: true`; the model is told not to retry. A `deny` policy returns the unavailable/denied message above. File access refusal is `File access denied: <path> (<reason>)`; `Path is blocked (<pattern>): <path>` comes from the sensitive/hard blocklist (for example `.git`, `.env`, SSH keys, cloud credentials) and is not overridable by shell.
- **Sandboxed child runs** — children have no interactive user: permission asks, hook asks, `ask_user`, and approval-based waits fail with text prefixed `denied in subagent context: `, for example `denied in subagent context: <tool> requires permission, no interactive user here; parent must provide, pre-approve, or do it itself`, `<tool> requires approval, no interactive user here; ...`, or `<tool> requires user input, no interactive user here; parent must provide, pre-approve, or do it itself`. Shared-state writes from children are refused with `denied in subagent context: <tool> writes state shared with the parent thread or project; the parent must do it itself`. A parent must pre-approve permissions or perform the call itself.
- **Hook blocks** — `PreToolUse`, `PermissionRequest`, `PostToolUse`, and related hooks can return a blocked decision; the block reason becomes the tool result (`isError: true`) or a parked ask (`hook ask`). Inspect the agent's hooks and the hook runs panel. Hook failures also produce `hook_failed`, `hook_timeout`, or `hook_invalid_output` diagnostics for plugins.
- **Poll/loop controls** — repeated snapshot/poll calls return `poll_loop_denied` with a message; wait instead of polling.
- **Tool execution errors** — timeouts, file-not-found, command failures, MCP tool errors, and validation errors are returned as tool output with the message; fix the input or the underlying service. Shell commands have a default timeout of 120 seconds (max 600), grep 30 seconds, HTTP 30 seconds (max 600); pass explicit timeout parameters where the tool supports them.

## Content guard lines

Content-guard activity lines summarize screening; expanding the line shows the verdict, threshold, source, redacted excerpt, and heuristic hits. If the details are unclear:

| What you see | Cause | What to do |
| --- | --- | --- |
| **The evaluated content was not recorded for this event.** | The guard event has no `excerpt`: it was recorded before excerpts were added to guard events, or the screened content was empty. | Trigger the tool or inbound action again to record a new event with the excerpt; old events are not backfilled. |
| **No heuristic rule matched.** | The heuristic prefilter recorded no rule hits or signal ids for this content (heuristics are off, or the text matched no rule). | Rely on the verdict, confidence, and threshold explanation above; the Decision model still evaluated the content when heuristics are off. Finding details remain in **Settings → Content guard → Findings**. |
| Hint shows a skip reason such as `no_model`, `budget`, `timeout`, `invalid`, or `seam_off` | The scan did not receive a Decision verdict. | The content passed through unchanged. Attach a Decision model, raise guard limits, check the model, or enable the seam; see [Content guard](/security/guard/). |
| **Dry run** badge and **would ...** | The effective policy mode is `dry_run`; the verdict is recorded but no action is applied. | Switch the organization or scoped policy to `enforce` in **Settings → Content guard** when the action should apply. |

## Compaction issues

Compaction runs automatically at a threshold of the context window, on manual **Compact**, and on a single forced retry when the provider rejects a request for context overflow. Notes in the transcript explain skipped/failed passes:

| Note / event | Cause | Fix |
| --- | --- | --- |
| `Compaction is disabled: the context window of this model is unknown. Set the context window in the provider catalog or in the agent compaction settings.` | Model metadata has no `context_length` and no `contextWindowTokens` override. | Add the context window to the model or set `generation.contextWindowTokens`. |
| `Compaction is disabled: Max tokens reach the model context window. Lower "Max tokens" in the agent model settings.` | Output reserve (`maxTokens`) is greater than or equal to the context window (or output reserve leaves no room). | Lower `maxTokens` or raise the context window. |
| `Compaction failed: <error>. Continue work with the current context; it will retry on a later step.` | Summary model call failed, returned `finishReason` other than stop, or empty text (`summary pass rejected: ...`). | Check the summary/agent model credentials and limits; usually transient. |
| `Automatic compaction is paused: the last summary attempts failed repeatedly...` | Circuit breaker opened after consecutive failures (`breaker-open`). | Fix the summary model failure; the breaker resets when a pass succeeds. |
| `Context refills immediately after each compaction...` (`rapid-refill`) | Too many compactions in a short step window. | Finish the task without loading more data; reduce attachment/file reads. |
| Manual compact error `Compaction is not configured` / code `compaction_not_configured` | The agent/thread has no compaction port configured (manual pass unavailable). | Enable compaction in the agent's context settings; check the graph/agent config. |
| `compaction is not configured`, `no-cut-plan`, `empty-history`, `resume-pending`, `already-covered`, `invalid-output-reserve`, `near-threshold`, `breaker-open`, `rapid-refill`, `hook-blocked` skipped reasons | Pass was skipped by design: nothing to cut, resume pending, anchor covers history, hook blocked, near-threshold warning, output-reserve exhaustion, or an open failure/rapid-refill guard (which also applies to manual compaction). | No action unless the history is not shrinking when expected; inspect protected tokens/recent turns, summary model health, and PreCompact hooks. |
| `context overflow: forced compaction did not shrink history` | A provider 400/413 context/token/length rejection arrived; one forced compaction attempted and did not reduce the estimate. | Raise the model context window or lower prompt/tool output size; inspect oversized tool results and attachments. |
| Provider error `... context ... token ... length ...` (400/413) | Request exceeded the model window; forced overflow compaction is attempted once automatically (unless disabled). | After recovery fails, shorten history or increase context window/`contextWindowTokens`. |

Compaction preserves recent turns/tokens (`protectTokens`, `protectRecentTurns`), context messages, and the latest summary anchor; a few large files or tool outputs may outpace the summary. Default bulk window is the model context window minus an output reserve capped by `outputReserveRatio` (default 0.1). See [Context compaction](/threads/compaction/), [Models and context](/agents/context/), and the agent's compaction settings.

## Budget errors

Per-run budgets are `budget.maxSteps`, `budget.maxTokens`, and `budget.deadlineMs` (shown as **Deadline, sec**); the daily USD cap is `budgetUsdDaily` on the agent and `orgDailyBudgetUsd` in org settings. Defaults for a new ReAct agent with no budget JSON are `{ maxSteps: 50, policy: "ask" }`. Delegates force `policy: "error"`.

| Situation | Behavior |
| --- | --- |
| Limit reached with `policy: "ask"` (non-delegate, non-sandbox) | Run parks in `needs_input` with `budget/<runId>/<nodeId>/<stop>`; the prompt shows **Budget limit reached**, `used X of Y`, **Extend by** (default `extendDefaultPct` of the limit, at least 1; minutes for deadlines, default 25%), **Continue** resumes with the extension, **Stop** cancels. |
| Limit reached with `policy: "error"`, a sandboxed child, or a delegate | Run fails with code `budget_exceeded` and message `budget exhausted: <steps/tokens/deadline> limit <limit>, used <used>`. |
| `closeOnExhaustion` (**On exhaustion: Report**) | Run takes a final toolless closing step and settles `budget_exceeded` with `budget exhausted: the closing report is in the final answer` (or `output limit exceeded: the answer was cut off` if the closing answer hit the output limit). If no closing report can be composed, output is empty; the child report shows the limit/used amounts. |
| Steps remaining at `warnAtSteps` (default 3) | Runtime budget note warns the model (`warn: soon`, or `last` at ≤ 1 step). Token/deadline warnings fire below 20% left (`soon`) and ≤ 5% (`last`). |
| Manual answer to budget ask fails | Toast `Could not continue` / `Could not stop` with the API message; if the run is no longer waiting, `This run is no longer waiting for an answer`. |
| Daily USD cap reached before a run/step | `Daily budget exceeded for agent ...` or `Daily org budget exceeded for org ...`; workflow step admission returns codes `agent_daily_budget_exceeded` / `org_daily_budget_exceeded`. |
| Model output truncated in a workflow LLM step | `llm "<node>" output was truncated by the model output token limit (generation.maxTokens = N); increase generation.maxTokens or shorten the prompt. Reasoning tokens count toward the output limit.` |
| Rate limits / concurrency | Model requests queue and emit `Model quota reached (<rpm/rpd/tpm/tpd>): waiting Ns until the window resets.`; concurrency waits are handled by the model gate. Adjust provider/model rate limits in **Settings → Providers** or the model settings. |

Extending a run budget never extends the daily USD cap, and budgets apply to runs started after saving. See [Budgets and limits](/agents/limits/) and [Usage](/models/usage/).
