---
title: "Context compaction"
order: 3
description: "How Harnesys keeps long threads within the model context window: thresholds, triggers, preserved context, manual compaction and undo, and troubleshooting."
---

## Why compaction

A run sends the agent's message history and tool results to the model on every step. Unlimited growth would exceed the model's context window, increase cost, and push out important early instructions. Compaction replaces a middle window of that model-facing history with a single summary message produced by a model call. The durable thread journal is not deleted: the user still sees the full transcript, while the model sees the summary plus the protected tail.

Compaction is an agent-level policy stored on the agent's `threshold-summary` compaction port (`agent.compaction`). It is configured per agent in the agent config dialog under **Context** → **Compaction** ("Context compaction policy for this agent"), with a visual threshold bar showing the context window, usable window after reply reserve, auto threshold, pre-note point, protected tail, and reply reserve.

Compaction affects the agent's model history, not the desk transcript. A compaction message is recorded as a `compaction` event in the thread journal so the user can inspect, undo, or export it.

## Thresholds and triggers

### Policy settings

All settings live in the agent's Compaction pane. Empty numeric fields fall back to defaults or derived values.

| Setting | Default | Meaning |
| --- | --- | --- |
| **Summary model** | Same as agent | Optional model used to write the summary. "Empty = agent model for the summary call." The summary model must resolve (provider + model) or the pass fails. Sizing uses the smaller of the agent and summary model context windows. |
| **Auto compaction** | On | Compact automatically when the context reaches the threshold. Off stops automatic threshold summary passes and pre-threshold warning notes; manual `/compact` still works. |
| **Threshold, %** | 80 | Auto compaction fires when the estimated context reaches this percentage of the model context window. Ignored when **Max context tokens** is set. Clamped 10–100. |
| **Reply reserve cap, %** | 10 | Upper bound for the reply reserve as a percentage of the context window. Reserve = min(generation `max_tokens` or the model's max output, this cap, the window) and is subtracted from the window before the threshold applies. Clamped 0–90. If the usable window is zero or negative, auto threshold compaction reports `exhausted` (`invalid-output-reserve`). |
| **Protect recent, %** | 10 | Percentage of the model context window kept as the recent tail out of every compaction, manual included. Ignored when **Protect tail tokens** is set. Clamped 0–90. |
| **Protect recent turns** | Off (empty / 0) | Number of trailing user+agent turns kept out of every compaction, manual included. Empty = off. |
| **Max context tokens** | Derived | Absolute token budget that arms compaction across the whole context. Empty = Threshold % of the window; setting it overrides Threshold %. |
| **Protect tail tokens** | Derived | Absolute tail kept out of every compaction, manual included. Empty = Protect recent % of the window; setting it overrides Protect recent %. |
| **Pre-threshold note** | On | Warns the agent shortly before the compaction threshold so it can persist important notes. The switch is disabled in the UI when Auto compaction is off; both the `near-threshold` skip note and the `pressure` warning require Auto compaction and this switch to be on. |
| **Pre-note gap, %** | 10 | Fires the pre-threshold note when context reaches this percentage below the threshold (fraction of threshold). Clamped 0–90. |
| **Microcompact tool results (experimental)** | Off | Clears tool-result bodies of accumulated rounds behind the kept tail in one stepped pass, preserving prompt-cache stability between passes. |
| **Keep rounds** | 5 | Assistant rounds whose tool results stay intact for microcompact. |
| **Step rounds** | keep | Uncleared rounds that must accumulate before a microcompact pass fires. Empty = Keep rounds. |
| **Min gain** | 256 | Skip the microcompact pass when the estimated saving is below this many tokens. |
| **Pause after failures** | 3 | Pause compaction after this many consecutive failed summary calls. 0 = never pause. |
| **Rapid-refill window** | 3 | Steps window for the rapid-refill guard. 0 = never pause. |
| **Rapid-refill limit** | 3 | Pause compaction when this many compactions ran inside the rapid-refill window. 0 = never pause. |
| **Compaction retry on overflow** | On | On a provider context-overflow error, run a forced compaction and retry the step. Off = surface the error directly. |

If `maxContextTokens` is not set and no context window is known, the fallback max context is 262,144 tokens; the fallback protect tail is 32,768 tokens. The protect tail is capped so at least `min(1,024, maxContextTokens / 2)` tokens remain available for a cut. With a known window, `threshold = min(maxContextTokens, window - reserve)` and `protectTokens` is similarly bounded by the threshold.

The context usage card in the composer shows the same threshold bar and **Window unknown** state for models without context-window metadata. Sending is disabled when the model has no context window.

### Triggers

1. **Auto threshold** — before model calls, when auto compaction is enabled and the estimated prompt (including tool definitions, using the provider-anchored estimator unless `usageAnchor: false`) is at or above the effective threshold, a compact pass runs for the run's messages.
2. **Pre-threshold warning (`near-threshold` skip and `pressure`)** — the warn-from point is `threshold * (1 - preThresholdGapRatio)`. With Auto compaction on and Pre-threshold note on, a prompt between warn-from and threshold yields a skipped `near-threshold` pass and adds the "Context is approaching the compaction threshold" note; no summary pass runs. If auto compaction is skipped by a guard while context is at or above warn-from, a `pressure` event adds the "Context is almost full" note once per run. When Auto compaction or Pre-threshold note is off, neither warning fires. The gap setting is **Pre-note gap, %** (default 10, clamped 0–90).
3. **Forced overflow compaction** — when a provider reports a context-overflow error and **Compaction retry on overflow** is enabled, a forced compaction pass runs and the same model step is retried once after successful compaction. If compaction cannot shrink history, the error is surfaced.
4. **Manual compaction** — `/compact` in the composer or the compact API (`POST /api/threads/:threadId/compact`) runs a manual pass, either by queueing a compaction request on an active run or by creating a dedicated `purpose: 'compact'` run when the thread is idle. The manual pass uses reason `manual`, applies the same protected tail, checks output-reserve exhaustion, the failure breaker, and the rapid-refill guard, and emits PreCompact/PostCompact hooks. It does not check the threshold, so it compacts below the threshold by design.
5. **Microcompact** — when enabled, each step first runs the experimental microcompact pass. It collects assistant rounds before the kept tail; if at least `stepRounds` rounds have intact, non-error, non-vision-media tool results and the estimated saving meets `minGainTokens`, it clears those tool bodies to "[Old tool result content cleared] Re-run the tool if you need the content again." in one pass. This does not call a model and does not replace the summary pass; history stays byte-stable between passes so provider prompt caches remain warm.

### Guards and hooks

- **Consecutive failure breaker** — a summary call fails on provider error, missing summary model, non-`stop` finish reason, or empty output. After `compactionFailureLimit` consecutive failures (default 3), automatic threshold, overflow, and manual passes are skipped with reason `breaker-open` until the guard resets (a new run/guard). 0 disables the breaker.
- **Rapid-refill guard** — if at least `rapidRefillMaxCompactions` compactions completed within the last `compactionRapidRefillSteps` steps (default 3 and 3), further auto, overflow, and manual compaction is skipped with reason `rapid-refill`. Set either to 0 to disable.
- **PreCompact hook** — runs before cutting with `trigger: 'manual' | 'auto'`. A blocking PreCompact hook prevents the pass and yields `hook-blocked`.
- **PostCompact hook** — runs after a successful summary message is committed, with the same trigger.
- Skip reasons include `empty-history`, `resume-pending`, `invalid-output-reserve`, `already-covered`, `no-cut-plan`, `hook-blocked`, `empty-window`, `near-threshold`, `breaker-open`, and `rapid-refill`. Manual requests can also return `run-paused`, `compaction-in-progress`, and `cancelled` from the server request layer.

## What is preserved

A summary pass works on the internal message list, not the visible journal:

```mermaid
flowchart TD
  A["Compaction trigger"] --> B{"Trigger type"}
  B -->|"manual"| C1{"Output reserve leaves a usable window?"}
  C1 -->|"no"| R1["Skip: invalid-output-reserve"]
  C1 -->|"yes"| G["Run guards and checks"]
  B -->|"auto threshold"| C2{"Output reserve leaves a usable window?"}
  C2 -->|"no"| R1
  C2 -->|"yes"| D{"Context at threshold?"}
  D -->|"no, inside pre-note gap"| R2["Skip: near-threshold warning note"]
  D -->|"no, below gap"| R3["No compaction"]
  D -->|"yes"| G
  B -->|"forced overflow"| G
  B -->|"microcompact"| MC["Clear old tool result bodies in one pass, no model call"]
  G -->|"breaker-open, rapid-refill, resume-pending or empty history"| R4["Skip with reason"]
  G --> H{"History already covered or no closed cut boundary?"}
  H -->|"yes"| R5["Skip: already-covered or no-cut-plan"]
  H -->|"no"| I["Plan cut: previous anchor, protected tail or recent turns, closed boundary"]
  I --> J["PreCompact hook"]
  J -->|"blocked"| R6["Skip: hook-blocked"]
  J -->|"allow"| K["Summarize head messages with the summary model"]
  K --> L["Keep summary, latest context events per kind, protected tail and later messages"]
  L --> M["PostCompact hook, compaction event and Markdown file"]
```

1. **Anchor** — the latest compaction message in the history marks `coveredUntil`. Messages up to and including that index are already covered.
2. **Protected tail** — walking backward from the newest message, the pass accumulates estimated tokens until `protectTokens` is reached; that index becomes the cut limit. If `protectRecentTurns` is set, the cut also stops before the last N user turns (where a user turn is a `role: 'user'` message that is not a context event). The protected tail is never summarized, in manual or auto compaction.
3. **Closed cut boundary** — the cut is placed at the nearest closed boundary before the protected tail. Context events are never boundaries; an assistant message with tool calls is only a closed boundary once all of its tool call ids have matching tool messages before the next assistant message. The cut is extended through following tool results so a tool call and its result are not split.
4. **Head selection** — the head being summarized is every message after the previous anchor up to the cut, excluding prior compaction messages. If there is no head, the pass is skipped (`empty-window`). If no cut boundary exists before the protected tail, it is skipped (`no-cut-plan`).
5. **Summary generation** — a model call receives the head messages plus the summary system prompt. When compacting after a previous summary, the previous summary content is included in a `<prior-summary>` block with merge rules: the newer conversation wins conflicts, carry forward goals, constraints, and decisions, move finished work to Completed. The summary uses no tools and must return `finishReason: 'stop'` with non-empty text. Its expected Markdown structure is Objective, Important Details, Decisions, Work State (Completed, Active, Blocked), Next Move, and Relevant Files; it tells the model to preserve exact file paths, symbols, commands, error strings, URLs, and identifiers and to keep every section.
6. **Context events** — the latest context event of each kind within the covered window is retained and re-appended after the compaction message unless a newer context event of that kind exists after the cut. This preserves things like mode directives, recommended skills, memory, feedback, capabilities, and budget policy that are injected as context rather than conversation.
7. **What the model sees after compaction** — the compaction summary message (as an assistant message with kind `compaction`) followed by the preserved context events, the protected tail, and all later messages. The compaction message records `coveredFrom`, `coveredUntil`, `messageCount`, reason (`threshold` / `manual` / `overflow`), token estimates before and after, covered count, usage of the summary call, summary model, and a durable boundary cursor (event sequence / run id + seq) used to re-anchor on resume.
8. **Durable journal** — the compaction event is stored in the thread journal and written as a Markdown file in the thread's `.runtime/compactions/` directory (header with timestamp, id, reason, covered range, token before → after, and model; body with the summary). Failure to write the file is logged as a warning and does not fail compaction. Compaction summary model usage is recorded in usage rollups with purpose `run.compact`.

The desk shows the latest compaction boundary in the transcript: runs before the boundary are dimmed, a "Summarized context N → M" separator marks the live window start, and the compaction card shows reason (Manual/Auto), token before → after, and a **Show summary** toggle when a summary is present. A running compaction shows **Compacting…** with a **Cancel** button (cancels the compaction request/run). Pending manual compaction shows a **Compacting…** card with **Cancel**.

**Undo compaction** — the compaction card in the latest compact run has a **Restore history** button when the thread is idle and the compaction is the last compacting run. Undo cancels any active run in the thread, finds the latest `compaction` event and its preceding `compaction.progress` events, deletes the event range from the earliest progress event through the compaction anchor, forgets cached thread sessions, and broadcasts `log-changed` deletions. The client updates its history cursor, applies the deletion, and refreshes the thread. Only the latest compaction can be undone; the journal events after it are preserved.

## Manual compaction

- **Slash command** — type `/compact` in the composer. The slash-command description is "Compact this thread window now". On success the thread refreshes and shows the compaction card; if not compacted, a toast reports the reason:
  - "Compaction unavailable: output reserve exceeds the context window" (`invalid-output-reserve`)
  - "Compaction unavailable: a run is still in progress" (`resume-pending`)
  - "Compaction unavailable: the run is paused waiting for input" (`run-paused`)
  - "History is already fully compacted" (`already-covered`)
  - "Compaction blocked by a PreCompact hook" (`hook-blocked`)
  - "Compaction paused: the last summary attempts failed repeatedly" (`breaker-open`)
  - "Compaction paused: context refills immediately after each compaction" (`rapid-refill`)
  - "Nothing to compact: the thread has no messages" (`empty-history`)
  - "Compaction is already running" (`compaction-in-progress`)
  - "Compaction cancelled" (`cancelled`)
  - "Nothing to compact: the tail is protected by recent-turn settings" (`no-cut-plan`)
  - "Nothing to compact" (other skips, such as `empty-window`)
- **API** — `POST /api/threads/:threadId/compact` requires write access to the thread and streams SSE frames: `compact.accepted` with `{ runId }`, then `compact.result` with the outcome, or an `error` frame. If the thread has no active run, a `purpose: 'compact'` run is created for the primary agent member; manual compaction requires the thread to have an agent member ("thread … has no agent member; add an agent in thread settings before compacting"). If an active run exists and is `running` or `queued`, the compaction request is queued to that run and executes on its next compaction check; if the active run is `needs_input` or `waiting`, the request fails with `run-paused`. A second concurrent request returns `compaction-in-progress`. Closing the request aborts/withdraws the pending request.
- **Undo API** — `POST /api/threads/:threadId/compact/undo` removes the latest compaction and returns `{ removedThreadSeq, summary, cursor }`; it requires thread write access and errors "no compaction to undo" if none exists.
- **Auto compaction off** — set **Auto compaction** off in the agent Compaction pane to disable automatic threshold summary passes and pre-threshold warning notes; `/compact` still works because manual passes run with reason `manual`. The pre-threshold note switch is disabled in the UI while auto is off. Microcompact and overflow compaction retry remain controlled by their own switches; the failure breaker and rapid-refill guard still apply to automatic threshold, overflow, and manual passes.

Manual compaction respects the protected tail and recent-turn protection, the PreCompact hook, output-reserve exhaustion, the failure breaker and rapid-refill guard, and the `already-covered` / `no-cut-plan` checks. It does not check the threshold, so it compacts below the threshold by design. It never compacts messages after the protected tail.

## Troubleshooting

| Symptom | Cause | What to do |
| --- | --- | --- |
| Auto compaction never runs | **Auto compaction** is off, or context stays below the threshold (or Max context tokens). | Enable Auto compaction; check the threshold bar in the agent Compaction pane and the composer context card. |
| Auto threshold compaction skips with `invalid-output-reserve` (slash-command mapping: "Compaction unavailable: output reserve exceeds the context window") | Reply reserve equals or exceeds the model window (for example a large generation `max_tokens` or a small model window), leaving no usable window. | Lower the output reserve cap or generation max tokens, or use a larger-window model. The reserve is subtracted from the window; ensure `window - reserve > 0`. |
| "Nothing to compact: the tail is protected by recent-turn settings" | Protect recent tokens/turns cover the whole history before a closed boundary. | Reduce **Protect recent, %**, **Protect tail tokens**, or **Protect recent turns**; remember the protected tail is kept even in manual compaction. |
| "History is already fully compacted" | The latest compaction anchor already covers up to the current end. | Add new messages, or undo the last compaction and compact differently. |
| "Compaction unavailable: a run is still in progress" | The run has a pending resume/ask state (`$resume` present) and cannot compact in the middle of resuming. | Respond to or cancel the parked run, then compact when idle. |
| "Compaction unavailable: the run is paused waiting for input" | The active run is `needs_input` or `waiting`. | Answer the prompt or wait for the run to finish, then run `/compact`. |
| "Compaction blocked by a PreCompact hook" | A PreCompact hook returned a block decision. | Inspect the agent's hooks; PreCompact hook decisions receive `trigger` `manual` or `auto`. |
| Compaction fails or pauses (`breaker-open`) | Summary model call failed (provider error, missing summary model, non-`stop` finish reason, or empty summary). After 3 consecutive failures the breaker pauses automatic threshold, overflow, and manual passes. | Check the summary model selection and provider health; the failure details appear in the compaction card when present / server logs. A summary model ref that cannot be resolved reports `summary model not found: provider/model`. |
| Compaction pauses (`rapid-refill`) | Too many compactions happened within the rapid-refill step window, usually because context refills immediately after each pass. Automatic, overflow, and manual compaction are skipped. | Raise the window or limit if intentional, reduce tool output size, enable microcompact, or use a larger context model. Defaults: 3 compactions in 3 steps. |
| Pre-threshold notes appear but no compaction | Context crossed the warning gap (or compaction was skipped by a guard); a pre-threshold/pressure note is intentional. | Normal behavior; lower **Pre-note gap, %** to narrow the warned band, or turn off **Pre-threshold note** or **Auto compaction** to silence it. |
| Context overflow error from the provider despite compaction configured | Overflow retry is off, the forced pass could not shrink history (`no-cut-plan`, guards, hook), or the provider window is smaller than the configured threshold (set **Max context tokens** or check model context window metadata). | Enable **Compaction retry on overflow**, verify model context window and max output, lower threshold/protect tail. |
| Compaction succeeds but the model seems to have forgotten details | Details were in the covered window outside the protected tail and were not carried into the summary; only the summary, preserved context events, and protected tail survive in model context. | Pin critical instructions in context files/system prompt, increase protected tail/turns, or undo and compact with a larger protected tail. The durable transcript itself still contains all events. |
| "Restore history" is missing | Undo is offered only for the latest compacting run when the thread is not streaming or compacting. | Finish/stop the run and try from the latest compaction card; or clear later compactions first. |
| Thread has no agent member | Manual compaction needs a primary agent member to create a compact run. | Add an agent in thread settings before compacting. |
| Compaction summary file missing | The thread `.runtime/compactions/` Markdown log write failed (logged as warning). | The compaction event is still in the journal and the diagnostics export's `compactions.json`; check filesystem permissions or disk. |

For diagnostics, thread settings' **Download thread diagnostics** includes `compactions.json` and the full event journal; the inspector's raw model requests tab includes summary model calls when raw request logging is enabled. See [Diagnostics](/troubleshooting/diagnostics/) and [Models and context](/agents/context/) for model window configuration.
