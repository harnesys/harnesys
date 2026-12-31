---
title: "Threads and runs"
order: 0
description: "The thread and run model behind every conversation: thread kinds, policies, membership, run lifecycle, stored messages and queue, approvals, and observability."
---

## Thread model

A thread is a conversation container and the owner of an ordered event journal. Each thread has:

- **Kind** — `direct` (two people, private), `chat` (one person and one agent), `group` (two or more actors, mixed people and agents), `issue` (exactly one runtime agent, linked to an issue), `workflow` (internal read-only step transcript; hidden from desk lists, Inbox, search, and pickers), or `subagent` (a spawned-child transcript readable through its parent thread).
- **Origin** — `user`, `automation`, or `eval`; shown as badges in the desk.
- **Title, icon, color** — title 1–120 characters; icon and color are group appearance settings.
- **Visibility** — `org` or `members`. Effective visibility is forced for some kinds: issue threads are always org-readable, direct threads are always members-only, hidden workflow/subagent threads are members-only. Chat threads default to `members`; groups default to `org`.
- **Members** — actors with a role `owner` or `member`, join time, and per-member mute state. Direct threads always have their two people and membership cannot change. A member with role `owner` or a principal with `member.manage` can manage non-direct members.
- **Participants** — external integration participants (`provider`, `providerUserId`, `displayName`, `username`, role `member` or `blocked`, last seen time) that appear alongside members.
- **Policy** — versioned record (`version` 1 or 2) holding history seeding (`historyMode`, `historyLast`, `historyFromRunId`, `historyFromSeq`), group routing (`mentionGating`, `responderMode`), context files (`contextFiles`), and message feedback (`messageFeedback`). `autoReplyAgentId` is stored on the thread itself alongside the policy.
- **Fork metadata** — `parentThreadId`, `forkAt`, and `inheritedEventCount` for branched threads. Forking group threads is not supported.
- **Runtime state** — `activeRun` snapshot, `lastError`, `runMode`, `runProfileId`, `workspaceRef`, `bindingLocked`, `archivedAt`, `pinned`, `mutedAt`, `unread`, and `lastSeenAt`.
- **Journal** — sequentially numbered `threadSeq` events plus per-run engine events. `lastThreadSeq` tracks the conversation sequence.

Access rules enforced by `ThreadAccessService`:

- Reading requires an actor and either membership (for `members` visibility), `desk.read` (for organization-visible threads), `desk.read` for workflow threads, or parent thread access for subagent threads. An orphaned `members` thread with no active owner can be read by a principal with `member.manage`, except for direct threads, which never fall back.
- Writing requires read access plus the `desk.write` capability.
- Creating a thread requires `desk.write` in the principal's organization.
- Managing members requires thread ownership or `member.manage` for non-direct threads.
- Mention targets must belong to the thread; mentioning a non-member is rejected.
- Closed-issue threads reject run starts and message sends until the issue is reopened.

### History seeding and context files

Runs do not always receive the whole thread history. The history policy decides how much prior conversation is seeded:

| Kind | Default history mode |
| --- | --- |
| `chat` | Full history |
| `issue` | Full history |
| `group` | Last N runs, default `historyLast = 10` |
| `direct` | Members-only chat; no agent run |
| `workflow` | None (step transcript only) |
| `subagent` | Full history |

`historyMode` can be overridden to `full`, `none` ("this run only"), or `last` with `historyLast` (0–100). A history anchor (`historyFromRunId` + `historyFromSeq`) overrides the mode and seeds history from the anchored message onward until cleared; the message action "Set history anchor" sets it.

Context files are injected into the system prompt of every run in order; earlier files win on conflict. The default is `AGENTS.md` enabled; a thread opts out by saving an explicit empty list. Files are relative to the run root, at most 20, and enabled files only. See [Context](/agents/context/) and [Messages and queue](/threads/messages/) for the UI.

### Thread kinds and responder routing

- **Chat** — one person and one agent. The agent's actor is a member; `responderMode` defaults to `auto` (the agent answers unaddressed messages).
- **Direct** — two people, no agent run. Created through `POST /threads/dm`; a request targeting an agent instead reuses/creates a chat with that agent.
- **Group** — at least two actors, any mix of people and agents. `responderMode` defaults to `mention`; explicit mention chips, text `@handle` mentions (outside code spans/fences), and quoting an agent address responders. With no addressed agent and responder mode `auto`, `autoReplyAgentId` is used when set; if no responder resolves (including in the default `mention` mode) the message is stored without starting a run. Setting `mentionGating` (`Ignore @mentions` in the UI) ignores all mention addressing (text `@handle`, explicit `mentionedActorIds` chips, and quoted agents) and addresses every agent member.
- **Issue** — linked to one issue and one runtime agent; runs can be started by board rules, manual "Run task", or issue nudges. The issue worktree and workspace may lock thread binding.
- **Workflow** — created by the workflow agent step runner; read-only and hidden from normal surfaces.
- **Subagent** — spawned-child transcript associated with a parent thread; read access follows the parent.

## Run lifecycle

A run is one execution segment of the thread. Its lifecycle status is one of:

| Status | Meaning |
| --- | --- |
| `queued` | Created and waiting for a worker to claim it; also the status after a retry or an answer/resume. |
| `running` | Claimed by an engine instance with a lease; actively executing. |
| `needs_input` | Parked on a human ask/approval (`ask` event, interrupt). The thread has a pending HITL card. |
| `waiting` | Parked on a wait/timer/gate, or waiting for placement/capacity before admission. A waiting run may be resumed by a timer, `awaitKey` wake, or user response. |
| `completed` | Finished successfully (`run.completed`). |
| `failed` | Finished with an error (`run.failed`). |
| `cancelled` | Cancelled by user or stop (`run.cancelled`). |
| `dead_lettered` | Terminal failed state used when a run cannot be delivered or retried; treated as terminal alongside completed, failed, and cancelled. |

A thread has at most one active non-terminal root run. Starting a new run while one is active returns a conflict (`runId` or `pendingAskId`), which the desk turns into a queued message.

Key transitions:

- Create with `queued` (or create+wait for placement/capacity); claim sets `running` with a lease and bumps the lease epoch. The engine renews its lease periodically; a lost lease aborts execution and prevents the stale worker from committing events.
- `running` → `needs_input` on an ask (tool permission, `ask_user`, budget, browser login, or delegated approval).
- `running` → `waiting` on a wait node/await gate, with optional `waitFireAt` timer or `wakeKey`.
- `needs_input` or `waiting` → `queued` when the user responds/rejects or a timer/wake fires (with `hitl.answer` or `wait.resumed` event).
- Any non-terminal → `cancelled` on cancel (`run.cancelled`, reason).
- Terminal statuses are `completed`, `failed`, `cancelled`, `dead_lettered`.

Engine event types include `run.started`, `node.*`, `model.requested`, `model.retry`, `model.throttle`, `model.completed`, `tool.requested`/`completed`/`failed`, `control.*`, `agent.spawned`/`handoff`/`completed`/`failed`, `map.*`, `wait.started`/`resumed`, `interrupt.triggered`, and `run.completed`/`failed`/`cancelled`/`dead_lettered`. The transcript and journal fold these events into runs and segments; the full event reference is in [Events and lifecycle hooks](/reference/events/).

The run engine runs a graph for the agent. A run can call tools, spawn child runs, wait, park for input, compact context, and resume from its persisted runtime state. Long-running child work is tracked as background spawns (subagents) and reports back to the parent. See [Runs](/threads/runs/) for starting, stopping, retrying, capacity, and child semantics.

## Messages and queue

User and agent conversation messages are stored as thread events with monotonically increasing `threadSeq` values. A send operation:

1. Authorizes the caller (read access plus `desk.write`), checks the issue run gate, and resolves the target actor(s) and mode/skills/attachments/mentions.
2. Enqueues a message (optional attachments, quote, client event id, mentioned actor ids, origin, target agents) with deduplication by client event id. A duplicate send returns `status: stored` with reason `duplicate` and the existing `threadSeq`.
3. Notifies mentioned members and touches the thread.
4. If there is an active run or a waiting run, stores the message as deferred (`reason: deferred`) or queues it for the next run. Queued messages can be listed, removed, or delivered ("Send now") while the thread is busy.
5. Otherwise starts a run for the resolved agent(s), creating a `run.started`/user event and returning `{ status: 'queued', runId, threadId }`.

Group threads store one user message and queue a run for each addressed agent; runs execute one at a time because the thread allows only one active root run. Unaddressed messages with no responder return `{ status: 'stored', reason: 'no_responder' }`.

Messages carry Markdown text, attachments, quote (`threadSeq`, author, text), author metadata, mentioned actor ids, mode, skills, and origin. Editing or deleting a user message truncates history from that message onward (server `DeleteThreadEventUseCase`); deleting an error event removes only that error. See [Messages and queue](/threads/messages/) for request/response shapes and UI behavior.

## Inputs and approvals

Runs pause for human input in two related ways:

- **Ask / interrupt** — the agent or a tool gate emits an `ask` event with `askId`, `schema`, `source`, optional `prompt`, and optional `tool` context. The run transitions to `needs_input` and the thread exposes a HITL prompt card. Responding sends a payload validated against the stored resume schema; rejecting records a rejection with an optional note. Both transition the run back to `queued` with `hitl.answer`. If the run has moved on or the ask id is unknown, the response fails with a conflict (`unknown_run`, `unknown_interrupt`, `already_resumed`, `run_terminal`, `resume_validation_failed`).
- **Auto mode** — when the agent or organization enables the permission classifier, ask gates are classified before parking: `allow` runs the call with an `approved by auto mode` note, `deny` returns a tool error, and `ask` or any classifier failure parks the run as usual. See [Permission gates](/tools/permissions/).
- **Approval records** — tool, shell, file access, spend, memory, question, and agent-change approvals are stored as approval records and surfaced in the Inbox and thread cards. Approvals have `pending`, `approved`, `denied`, `cancelled`, and `superseded` statuses. A decision records the winner and resumes the parked run when applicable; deciding an already-decided approval returns "Already decided". Approved rules (shell/file path scopes, operation grants) may be persisted to permission rules for the agent. `Stop run` cancels a parked run from the approval card.
- **Browser login** — `browser_login` asks use a dedicated card that submits login input to the active browser-login attempt and resumes the ask with `{ provided: true }`, or rejects it.
- **Budget** — budget asks allow extending the run by steps, tokens, or minutes, or stopping.

Approval and ask delivery, escalation notifications, and rule persistence are covered in [Tool permissions](/tools/permissions/), [Approvals troubleshooting](/troubleshooting/approvals/), and [Notifications](/desk/notifications/).

## Observability

The system exposes thread and run activity through several layers:

- **Thread sync and history** — the API returns a summary, event pages (`tail`, `before`, `range`, `aroundThreadSeq`, `aroundRunId`), and deletions. The desk loads 12 runs at a time, prefetches history for the focused thread, and caches up to 8 mounted threads. The sync endpoint bounds responses to 5,000 events / 500 deletions and reports `hasMore`, `reset`, and cursor information. In-thread search is exposed at `GET /orgs/:orgId/threads/:threadId/search?q=`; the desk header control jumps to a hit with surrounding history loaded and a brief highlight.
- **Realtime** — thread events, log changes, thread errors, approvals, notifications, desk events, terminals, and fleet changes stream over `/api/events/watch`; active runs stream events over the run SSE endpoint (`fromSeq` supported). On reconnect the desk resynchronizes open and client-tracked active threads, and a stale thread summary never revives a run that already delivered a terminal event locally (including events still in the client frame buffer). See [Realtime channels](/api/realtime/).
- **Consolidated event feed** — `GET /threads/:threadId/runs/:runId/events` streams a run's events; `GET /threads/:threadId/events/:threadSeq` fetches one event (used to load truncated tool output).
- **Inspector** — thread tabs expose **Inspector** (plan, model, skills, MCP, scorecards, project), **Files**, **Memory** (including triage), **Requests** (raw model requests), **Graph trace**, and **Thread settings** tabs.
- **Diagnostics export** — thread settings can download a zip (`harnesys.thread-dump`, version 1) with manifest, thread summary, errors, compactions, runs, snapshots, plan, attachments, `events.jsonl`, raw model requests, and tool outputs. See [Logs and diagnostics](/troubleshooting/diagnostics/).
- **Audit and usage** — run starts are audited, token usage is rolled up per run/thread/subagent, and usage reports break down by model, agent, issue, or run. See [Audit log](/security/audit/) and [Usage and costs](/models/usage/).
- **Agent tools** — `threads` (`list`/`tail`/`inbox`), `threads_history`, `threads_search`, `threads_wake`, `threads_manage`, and `threads_member` expose thread state and journaling to agents with scope checks. See [Agent and thread tools](/tools/reference/agents/).

For UI details, see [Threads and chat](/desk/threads/), [Transcript and run details](/desk/transcript/), and [Thread journal](/desk/journal/). For API endpoints see [Threads and runs API](/api/rest/threads/).
