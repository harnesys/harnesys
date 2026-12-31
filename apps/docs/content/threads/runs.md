---
title: "Runs"
order: 1
description: "Run states, starting and stopping runs, retries and resumes, parent and child runs, capacity and the waiting queue, and the run transcript."
---

## Run states

A run is stored in the run lifecycle store with `runId`, `threadId`, `agentId`, `agentName`, `status`, `attempt`, `leaseInstanceId`, `leaseExpiresAt`, `leaseEpoch`, `lastSeq`, `parentRunId` (for children), `purpose` (`compact` for manual compaction runs), `attribution`, and `environmentJson`. Lifecycle statuses are:

| Status | Meaning |
| --- | --- |
| `queued` | Ready to be claimed by an engine instance. Also the state after a manual retry or a response/rejection resumes a parked run. |
| `running` | Claimed with a lease and actively executing. The lease is renewed while the engine runs; losing the lease aborts execution and stops stale commits. |
| `needs_input` | Parked on a human ask/approval. `interruptId` names the pending ask. |
| `waiting` | Parked on a wait (timer, `awaitKey`, gate) or waiting for placement/capacity. `waitFireAt` and `wakeKey` hold the wake trigger. |
| `completed` | Terminal success; the run emits `run.completed`. |
| `failed` | Terminal failure; emits `run.failed`. |
| `cancelled` | Terminal cancellation; emits `run.cancelled`. |
| `dead_lettered` | Terminal state for runs that could not be delivered or completed; counted as terminal in reconciliation, usage, and issue dispatch. |

Non-terminal statuses are `queued`, `running`, `needs_input`, and `waiting`. A thread may have only one active non-terminal root run at a time; `SessionHandle.send` rejects a new send with `thread_busy` or `pending_ask` if one exists, and the thread send API handles the conflict by queueing the message.

```mermaid
stateDiagram-v2
  [*] --> queued: run created
  queued --> running: worker claims lease
  queued --> waiting: placement or capacity unavailable
  queued --> failed: target unavailable
  queued --> cancelled: cancel
  running --> needs_input: ask or approval parks
  running --> waiting: wait node, timer, awaitKey or gate
  running --> queued: local lease lost and requeued
  running --> completed
  running --> failed
  running --> cancelled: cancel or stop
  waiting --> queued: timer, wake, response or placement
  waiting --> running: remote worker reports events
  waiting --> needs_input: wait timeout interrupts
  waiting --> failed: wait timeout, node removed or claim denied
  waiting --> cancelled: cancel
  needs_input --> queued: respond or reject
  needs_input --> cancelled: cancel
  failed --> queued: manual retry
  cancelled --> queued: manual retry
  completed --> [*]
  failed --> [*]
  cancelled --> [*]
  dead_lettered --> [*]
  note right of dead_lettered: terminal state for runs that could not be delivered or completed
```

`RUN_NON_TERMINAL` and the terminal event set are defined in the Harnesys engine constants. Run `attempt` increments on retries, lease requeues, and resumptions; `leaseEpoch` increments when a lease is claimed and gates every event append and lifecycle transition so a stale executor cannot write after losing ownership.

## Starting and stopping

### Starting

User runs start through:

- `POST /api/orgs/:orgId/threads/:threadId/runs` (or the alias `POST .../send`), with a `SendThreadRunBody`: text, optional quote, mode, skills (max 10 names matching `[A-Za-z0-9:_-]{1,120}`; skills require text or attachments), attachment ids, client event id, origin, correlation id, workspace fields (`sourceId` + `worktreeId` together, or `workspaceRef`, not both), optional `agentId`, and up to 20 `mentionedActorIds`.
- Issue flows (board rules, dispatch, manual "Run task", issue nudge) and automation/eval flows that use the same dispatch path with their own trigger and attribution.

The send use case authorizes the caller, checks the issue run gate, resolves responders and the target agent, checks the agent is runnable and the daily budget permits, resolves the run environment/placement, validates requested skills, persists the user message, and dispatches the run. Accepted responses are:

- `{ status: 'queued', runId, threadId }` — run created and admitted; claimed by a worker.
- `{ status: 'waiting', runId, threadId, waitingForProfileId }` — no execution profile/host or capacity slot is available; the run is parked in the placement queue.
- `{ status: 'stored', reason, threadId, threadSeq }` — message stored without starting a run; `reason` is `duplicate` (same client event id), `deferred` (thread busy / queue), or `no_responder` (nobody addressed in a group).
- A validation/conflict error (for example closed issue, inactive agent, missing agent member, daily budget exceeded, or unauthorized workspace).

A run start is audited as `run_requested` and emits `platform:runs:started`. Root run admission checks capacity before dispatch; child, compaction, and internal resume runs follow their own admission rules (see below).

### Stopping

- **Cancel** — `POST /api/orgs/:orgId/threads/:threadId/runs/:runId/cancel`. It removes any pending placement, cancels the executor (or sends a `WORK_CANCEL` command to the worker that holds the claim), releases issue execution state, and verifies the run reached a terminal status; if not, it returns a conflict. The engine emits `run.cancelled` with the reason (`run cancelled by user` or `run cancelled`).
- **UI Stop controls** — the composer send button turns into **Stop** while streaming; the thread run status bar has **Stop**; approval cards have **Stop run** for parked approvals. The composer aborts its local stream and calls cancel, and if the send POST returns after the abort it cancels the accepted run too.
- **Restart** — the run status bar's **Restart** stops the current run and then retries it (or re-runs the issue task from a clean slate when the thread belongs to an issue).
- **Lease loss** — if a local executor loses its lease, the run is requeued locally with an advanced attempt and a `run.resumed` event (`local executor lost its lease; run requeued`); its non-terminal child runs are failed with `parent run resumed`. A running run owned by another dead instance whose lease expired is marked `failed` with `orphaned run: lease expired without completion` and its children fail with `parent run reaped`.

## Retries and resumes

### Manual retry

`POST /api/orgs/:orgId/threads/:threadId/runs/:runId/retry` retries an existing run rather than creating a new run id:

- Refuses a run in `needs_input` with "run has pending ask".
- Refuses a `running` run whose lease has not expired ("run lease held").
- Refuses a root run when capacity admission would queue it: "retry refused, nothing started: <scope> <label> holds X of Y runs. A retry cannot queue itself — wait for a slot to free, or use issue_nudge to queue a fresh run." Child runs, compaction runs, and runs without an agent skip this capacity check.
- Transitions the run to `queued` with `advanceAttempt: true`, clears `interruptId`, `waitFireAt`, and `wakeKey`, appends `run.resumed` (`run retried by user` or `subagent retried by user`), and kicks the claimer. The same `runId` is returned.

The engine resumes from the persisted runtime state for the run when it is claimed again. Retries on a failed run keep the same conversation and close the failure in the journal; retrying a subagent uses the same child `runId` and emits the subagent variant of `run.resumed`.

### Automatic provider retries and throttles

Inside a model step, transient provider failures are retried before the run fails:

- Rate-limit errors (HTTP 429 or "rate limit" messages) retry on a schedule of 10 s, 20 s, 40 s, 80 s, 160 s, and 300 s with ±20% jitter; server/transient errors retry on 2 s, 4 s, 8 s, 16 s, 32 s, and 60 s. `Retry-After`, `Retry-After-Ms`, and `x-ratelimit-reset` headers can extend the wait, capped at 600 s. A clean replay is allowed once if a stream already emitted output; after that no replay is attempted.
- Quota-exhausted errors (provider quota exhausted) are not treated as transient; the run surfaces the provider error.
- Each retry emits a `model.retry` event with `attempt`, `maxRetries`, `delayMs`, and a message such as "Rate limited (…): … Retrying 1/6 in 10s." The desk shows a countdown banner above the composer and in the run status bar.
- Local model quota buckets (`rpm`, `rpd`, `tpm`, `tpd`) can hold a request until the window resets; those emit `model.throttle` events with the limiting reason and resume time. The desk banner reads "Waiting for model quota (rpm) · next in Ns" or shows a resume time.
- Structured-output repair attempts and model stall restarts also emit `model.retry` events (with `code: 'model_stalled'` or repair messages) and count against their own configured limits (`structuredOutputRepairAttempts`, `stallMaxRestarts`).
- Context-overflow recovery can run a forced compaction pass and retry the same step once when `overflowCompaction` is enabled; a failure there does not increment the run attempt (it stays inside the same run).

### Human and wait resumes

- **Respond / reject** — `POST /api/orgs/:orgId/threads/:threadId/runs/:runId/respond` and `/reject` apply to runs in `needs_input` or `waiting`. The body carries `askId`, `payload` (validated against the stored resume schema), and optional `clientEventId` (or `note` for rejection). The lifecycle transitions the run to `queued`, clears the interrupt/timer fields, appends `hitl.answer` (with `rejected` and `note` when rejected), and kicks the claimer. Invalid payloads fail with `resume_validation_failed`; mismatched asks fail with `unknown_interrupt`; final runs fail with `run_terminal`; non-waiting runs fail with `already_resumed`.
- **Timer and await wakes** — a wait node with `delayMs`/`untilMs` parks the run in `waiting` with `waitFireAt`; a periodic wait ticker advances due timers. An `awaitKey` wait parks in `waiting` with `wakeKey` and a timeout; waking the key or timeout resumes the run (`wait.resumed`). `onTimeout` can be `fail`, `continue`, or `interrupt` (parks for input on timeout). A gate wait has no timer and resumes only when responded/rejected. `WAIT_DELAY_MS_MAX` is 7 days; `wait` timeout defaults to 30 minutes for await waits.
- **Browser login and delegated approvals** resume through the same respond/reject path; delegated approvals may be answered from another surface (e.g. the Inbox) before the local card is clicked; if another surface already decided, the local attempt reports "Already decided".
- **Parked approvals** — for `needs_input` runs with a pending approval, the run keeps its execution slot while waiting; a `Stop run` cancels it. Approval state and notification delivery are reconciled by sweeps so stale pending approvals do not remain actionable after the run is no longer waiting.
- **Retry after cancel/failure** uses the manual retry path; a retried run's `attempt` is incremented and a `run.resumed` event marks the attempt boundary. A retry of a thread whose agent is gone fails validation.

See [Tool permissions](/tools/permissions/) and [Troubleshooting: approvals](/troubleshooting/approvals/) for the decision semantics.

## Parent and child runs

There are two delegation mechanisms, plus in-run agent handoff and map fan-out:

- **Delegated child threads (`agents_spawn`)** — `agents_spawn` action `spawn` starts another agent in its own child thread of kind `subagent`. The child thread has `parentThreadId`, hidden metadata, full history, and the target agent as a member; it is readable through its parent thread's access. The call returns `{ ok, threadId, runId, agentId, agentName }`. The parent run journal gets an `agent.spawned` marker with `delegated: true` and `spawnId` set to the child thread id. When the child thread goes quiet (no active run, running subagents/jobs, queued messages, or pending reports), its result posts into the parent thread as a background-origin message addressed to the parent agent and wakes it; if the parent run is still recorded, the parent journal gets `agent.completed` or `agent.failed` (`delegated: true`). The parent can call `agents_spawn` actions `send` (idle child starts a run; busy child queues/steers), `retry` (stops any active run, drops queued messages, truncates the last parent-authored user message, and starts a fresh run), `history` (newest messages, limit 1–100, default 20), or `stop` only for threads it spawned. Child threads do not report back while they are still busy.
- **Background subagent runs (`agents_spawn_legacy`, `control:spawn`, map)** — background spawns create child runs inside the same thread whose `runId` is the spawn's `spawnId` and whose `parentRunId` is the parent `runId`. The parent journal records `agent.spawned` / `agent.completed` / `agent.failed` for these children, and child events are stored in the same thread log keyed by the child `runId`. Each spawn call requires `agentId`, a `budget` with `maxSteps` (the budget must be set; tokens and deadline are rejected, and the legacy tool schema also accepts a `policy` field that is ignored for sandboxed children), and a `workspace` (`source`, `worktree`, or `folder` path plus optional subpath and source read/edit levels). Spawn items are capped at 32 per call. A child cannot ask the user; asks become approval cards in the owning thread, and children are sandboxed with pre-granted permissions that may lift an ask but never a deny. `agents_run` controls a background child: `status` (board or one child detail with optional final output), `send` (queues a steering message targeting the running child run), and `stop` (aborts the child controller); it fails with `no running background agent with this spawnId in this thread` if the child is not running. When a background child settles, its report is enqueued as a background-origin steering message that wakes the parent thread if idle.
- **Handoff (`agents_handoff` / `control:handoff`)** — switches the active speaker agent inside the same run, emits `agent.handoff`, and recompiles the target agent's plan and tools. It creates no child run or thread; sandboxed runs and delegate targets cannot hand off, and the target must have a model.
- **Map** — fan-out child work tracked with `workerId` and `map.item.*` events, with a map item limit of 32.

The subagent tab fetches the run subtree (`getRunSubtree`) and merges it with live parent events, so a background child transcript stays live without switching tabs. Background children do not consume root run capacity slots. Aborting/cancelling the parent aborts registered child controllers; a requeued/reaped parent fails non-terminal children with `parent run resumed` / `parent run reaped` unless they are already terminal. Background child runs appear in the parent transcript with running status, elapsed/idle badges, steps/tokens, and an **open** action; the subagent view shows a task dock with the child's status, read-only transcript, context ring, stop and retry controls. Retrying a background child uses the child `runId` and emits "subagent retried by user"; delegated subagent threads start fresh runs in their own thread instead.

For spawn behavior and limits, see [Subagents and delegation](/agents/subagents/) and [Agent and thread tools](/tools/reference/agents/). For graph node mechanics, see [Graph node reference](/agents/graph/nodes/).

## Capacity and waiting queue

Run capacity is admitted before a root run is dispatched. Limits exist in four run scopes:

- **Organization** — `maxConcurrentRuns` from organization settings.
- **Board** — `maxConcurrentRuns` on the issue board (for issue-triggered runs).
- **Column** — `maxConcurrentRuns` on the issue board status (for issue-triggered runs in that status).
- **Agent** — `maxConcurrentRuns` in the agent's configuration.

The effective limit is the lowest configured limit that applies. The Limits settings pane shows the live matrix of all scopes, current usage, queued counts, and the rule: one slot per admitted root run (card runs, chats, automations, and retries) from admission until it reaches a terminal status; child, compaction, and resume runs take no slot; a run waiting for input keeps its slot. LLM calls have separate concurrency limits per provider and per model; the effective LLM limit is the lower of the two, counting only concurrent completion requests (embeddings, image, speech, and transcription calls are not counted).

When a run cannot be placed or admitted, it enters the **waiting** state instead of queueing for a worker:

- If no execution profile/host matches the run environment, the run is created through the waiting path with reason `decision.reason`, a `wait.started` event ("waiting for profile <profileId>"), and a pending placement row carrying the profile, run id, thread id, priority, trigger, candidate hosts with eligibility reasons, attempt, config revision, and payload (text, mode, skills, attachments, workspace, mentions, quote, client event id).
- If a slot is unavailable, the same waiting path is used with the capacity reason; the run stays in the placement queue until capacity frees.
- Placement candidates are re-evaluated by the placement watcher and can be listed through `GET /api/fleet/profiles/:profileId/queue` (with `X-Org-Id`). Items are sorted by effective priority; issue-triggered runs increase effective priority as they age. The desk Fleet **Execution** profiles pane includes the placement queue section.
- Placing a waiting run transitions it to `queued` (retry) on the selected host, or grants a worker claim and sends `RUN_PLACE` with a task envelope to a remote host; if placement cannot proceed, the placement row is released for another attempt. Attempts are tracked on the pending placement row, and configuration revision changes reschedule the queue.
- A waiting run that belongs to an issue keeps the issue's execution state and can be cancelled from the issue/thread/Inbox; cancellation removes the pending placement and releases issue execution. A run waiting for input keeps its capacity slot even while parked, so a human delay does not free the slot until the run reaches a terminal status or is cancelled.
- Fresh issue work can be queued through `issue_nudge` when a retry is refused by capacity; retries themselves never self-queue.

See [Execution and placement](/fleet/profiles/), [Budgets and limits](/agents/limits/), [Limits and defaults](/reference/limits/), and [Board flow](/work/flow/) for configuration and board-level scheduling.

## Run transcript

A run's transcript is assembled from its events (durable and live-only) plus its lifecycle record:

- The thread log stores events with `runId`, `seq` (per-run engine sequence), `threadSeq` (conversation sequence), `engSeq`, `at`, `type`, and metadata. Live-only `text-delta` / `reasoning-delta` chunks are streamed but not persisted; on terminal the live tail is flushed into the durable feed.
- The durable journal includes engine and session event types: `run.started`, `node.*`, `model.requested`, `model.usage`, `model.stats`, `model.retry`, `model.throttle`, `tool` (requested/streaming/completed/failed/skipped), `ask`, `hitl.answer`, `compaction`, `compaction.progress`, `context`, `guard`, `hook`, `source`, `file`, `agent.spawned`/`handoff`/`completed`/`failed`, `map.*`, `wait.started`/`resumed`, `placement.decided`, `graph.trace`, `memory`, `error`, `run.resumed`, `run.completed`, `run.failed`, `run.cancelled`, and `run.dead_lettered`.
- The desk folds events into runs and segments: user messages, text, reasoning, tool pairs, spawns, maps, compactions, handoffs, memory notices, placements, and approvals. It shows run stats and token usage from `model.usage` and `model.stats`, and the run status bar from the lifecycle state plus the last run error.
- Per-run events are streamable over `GET /api/orgs/:orgId/threads/:threadId/runs/:runId/events` (with `fromSeq`). The thread log sync/history endpoints return pageable events; a single event can be fetched with `GET /threads/:threadId/events/:threadSeq` (used to load truncated tool output).
- Raw model requests can be inspected in the inspector's **requests** tab, and the thread diagnostics export contains `events.jsonl`, `runs.json`, `snapshots.json`, `plan.json`, `errors.json`, `compactions.json`, `attachments.json`, raw model requests, and tool outputs.
- Run attribution tracks who started the run (direct user, agent/automation machine, via node) and displays attribution badges in the run status bar; `run_requested` is written to the audit log.

For UI rendering details, see [Transcript and run details](/desk/transcript/) and [Thread journal](/desk/journal/). For API routes, see [Threads and runs API](/api/rest/threads/).
