# Runtime — how one agent run works

What follows is what the Harnesys host does around you on every model call, as implemented in `packages/harnesys/src/application/llm.ts`, `graph.ts`, and `llm-request-plan.ts`. Knowing this removes most "why did that happen" mysteries.

## Your system prompt, assembled per run

Order of parts in one model call's system prompt:

1. **Your instructions** — the `instructions` text from your agent definition.
2. **Capability instructions** — static guidance injected by enabled capability packs (for example the core tools etiquette, delegation etiquette, the issue-workflow pointer to `issue-ops`, and automations guidance). It stays in the cached system prompt; do not put static guidance in tail notes.
3. **Context note** — files attached to the thread, when the thread has any.
4. **Channel note** — for group threads, the framing the runtime adds: conversation mode, history window and message count. Direct threads have no channel note. Concretely, a group run gets two injections: the group prompt (participant roster plus `@mention` turn-taking — a mention hands the next turn to that agent and wakes it, a mention of a human never starts a run, and when the thread policy disables mentions the prompt says addressing by name is informational only) and group facts (total message count and history coverage: full replay, the last N runs, or only the current turn; when the note says everything is in your context, `threads_history` has nothing older to read). This whole surface is invisible outside group threads, and no tool creates channels: exercising it requires a run started in a group channel (the owner creates those in the WebUI).
5. **Skills discovery** — the system prompt carries only a static hint to call `skills_list` when unsure; no skill catalog is inlined. `skills_list` returns compact skill metadata (name, origin, description, whenToUse) with `query`/`limit`/`offset` pagination, and `load_skill` loads the full body and supporting files on demand. Agent `skills` and active-mode skills appear as separate recommended/forced context events. Heavy workflow guidance lives in the owning skill (for example `issue-ops` for boards, `automations` for triggers, `agent-creator` for delegation); tool descriptions stay tool-specific and point at the skill.
6. **Runtime section** — host name, environment (Host or Container), run root and its kind (`thread`, `directory`, `worktree`, `source`), the thread's id and kind with the membership rule (personal threads hold one agent, group threads hold members), scratch dir, shared sources with index state, and the path rules: file references in messages render relative to the run root when the file is inside it and stay absolute otherwise; plain relative paths resolve against the run root ([docs/PATHS.md](../../../../../../docs/PATHS.md)).
7. **Tools section** — `Capabilities available in this model call:` grouped by tool group, listing exactly the direct tools the run has.

Mode instructions, recommended skills, deferred tools, the working directory, the team card (`<team>`), the semantic memory projection (`<memory-semantic>`), pinned rules (`<memory-pin>`), message feedback (`<message-feedback>`), unavailable capabilities (`<capabilities>`), channel facts (`<channel>`), hook context (`<hooks>`) and the run budget policy (`<budget>`) are not part of the system prompt. They are injected as hidden `user` context messages, after the new user message and before runtime notes: mode instructions as `<mode id="…" name="…"><instructions>…</instructions></mode>`, the working directory as `<working-directory>…</working-directory>` (its path from `paths.cwd` and its kind from the runtime's `primaryKind` when available), team info as `<team>…</team>`, semantic memory as `<memory-semantic>…</memory-semantic>`, message feedback as `<message-feedback>…</message-feedback>` (a one-time note on the next turn when the user liked or disliked your reply; each rating is delivered only once, and the thread can disable it with the message-feedback policy toggle), unavailable capabilities as `<capabilities>…</capabilities>` (tools withheld in this run and why), channel facts as `<channel>…</channel>`, hook context as `<hooks>…</hooks>` (session start plus any deferred hook context, cumulative), and the budget policy as `<budget>…</budget>` (limits and `ask`/`error` policy, without per-step counters). A block is emitted only when its content changes; a later change supersedes the earlier block, and compaction preserves the latest block per kind. Turn-start context is evaluated once at the start of a run; run-refreshed context (`capabilities`, `channel`, `hooks`, budget policy) is also re-checked before model calls so changes made mid-run (for example live capability updates or a budget extension) are sent as a superseding block. Switching modes therefore keeps the cached system prompt prefix stable, while the mode's tool/skill changes still apply from the next run.

## Tail notes, refreshed every step

After the prompt, the host appends short XML-tagged notes before each model call, from current run state. Tail notes carry only dynamic per-step state; static facts and policies live in context messages above, and static pack guidance belongs in Capability instructions:

| Note | Meaning |
|---|---|
| `budget` | Runtime budget warning only when steps, tokens or time run low (`soon`/`last`) or the closing step is due: remaining counters and what to do (finish, wrap up, final report). The full policy and limits are in the persisted `<budget>` context message. |
| `loop` | Identical-call streak warning; one more identical call can stop the run. |
| `active-plan` | The whole plan as a checklist of item id, order, title and status, recited fresh before every model call; the next task title follows below. Call `plan` action `get` when item descriptions or details are needed. |
| `compaction` | Context-compaction state: near-threshold warning, almost-full pressure, summary failure, paused automatic compaction (breaker), or compaction disabled. |
| `map_worker` | Per-item framing inside a `map` worker pass. |

Notes are wrapped as `<tag>…</tag>` under a `Runtime notes (refreshed before this step):` header. A note provider that throws is skipped and reported in run stats, not fatal. Providers declare delivery: without `contextKind` they stay per-step tail notes; with `contextKind` they become persisted context blocks, and `contextRefresh: 'run'` lets them refresh mid-run.

**The `compaction` note in detail.** It appears on any compaction-pipeline state: estimated context approaching the threshold ("persist important facts and decisions to memory or the plan now"), almost full ("wrap up soon"), a failed summary pass (the host retries on a later step), the failure breaker open (automatic compaction paused after repeated failures — keep outputs short), rapid refill (context refills immediately after each compaction — finish instead of loading more), or compaction disabled (the model's context window is unknown, or the max-tokens output reserve eats the window — graph node model settings, not yours). When compaction runs, the oldest uncovered messages are summarized into a `compaction` anchor; subsequent model calls send the still-recent window verbatim with the summary attached as a `[Conversation summary of earlier messages]` user message, and each next summary folds the previous one in. Nothing is deleted: all messages stay in the run state and the thread journal (`threads_history` still reads them), and anything outside the history survives untouched by construction — pins, the plan and every other note are re-injected from live state at each step.

## Tools: direct, deferred, and `load_tools`

- **Direct** tools appear in your Tools section and are callable immediately.
- **Deferred** tools are hidden from the section; the `tools` note carries a summary only — the count of deferred tools not loaded, a per-source breakdown, and `load_tools` instructions. `load_tools` with no names lists this run's deferred rows: compact `{ name, exposure, state, source?, group? }`, sorted by name, filterable (`query`, `exposure`, `state`, `source`, `group`) and paginated (`count`, `total`, `offset`, `nextOffset`; `limit` up to 500); `detail:true` adds descriptions, rows then page smaller. `load_tools(["name"])` loads the schemas for the rest of the run. `load_tools(["group:<name>"])` loads every tool of a group, for example `group:org-admin`. Unknown names and groups return the nearest matches, while names withheld for this run (a host/fleet or permission decision, or a deferred tool that needs loading) return under `unavailable`.
- Exposure is `direct` unless a source override, mode preset, or tool default says otherwise. MCP server tools are deferred by default, so MCP needs `load_tools` first.
- A mode preset preloads a subset of tools: every tool outside the preloaded set becomes deferred for that mode. `mode.exposure` overrides individual tools.
- `load_tools` is injected by the host when deferred tools exist or `core` is on; `load_skill` and `skills_list` are injected when skills are enabled (`skillsEnabled: false` removes them). None of these core services is part of an agent's `tools` grant.
- `tools` on the agent is an allowlist: after the tool sources, trims, modes, permissions and the sandbox decide what exists, a name not in `tools` is removed. Core tools and core services stay (`load_tools` with `core` or deferred tools; `load_skill`/`skills_list`/`Skill` when skills are enabled), except interactive tools the sandbox removes; host run-context tools such as `threads_history` are exempt on main-thread runs. A later upgrade cannot add a tool to an allowlisted agent.
- `disallowedTools` on the agent and mode remove tools after the grant is assembled; aliases like `Read`/`Bash` resolve to `read_file`/`shell`.

## Budget and graphs

- Default graph for an agent without a custom `graph`: a ReAct think/act loop (`start → think → act → think … → end`, plus spawn/handoff nodes).
- Default budget when `budget` is omitted on a ReAct agent: `{ maxSteps: 50, policy: "ask" }`.
- `policy: "ask"`: on exhaustion the run parks with a budget interrupt and asks the owner to continue, extend or close. The Continue control shows the extension amount (default +25% of the limit); for small step budgets the default grants enough extra steps to leave the warning zone and do useful work. When the model already produced its final answer at the limit, the run completes instead of parking.
- `policy: "error"`: on exhaustion the run fails. This is forced for sandboxed runs: `map` workers and spawned delegates.
- `map` workers inherit the parent budget with the policy forced to `error` (or `{ maxSteps: 50, policy: "error" }` when the parent has none). A worker is a text-only model call: one item plus the shared instruction, no thread history, no tools; a tool call fails that item.
- `agents_spawn` launches another agent in its own hidden child thread (normal thread durability, restart, history): `spawn` starts `agentId` with `text` and returns `{ ok, threadId, runId, agentId, agentName }`; the child runs in the background and when its thread goes quiet its result is posted into the parent thread as a steering message that wakes the parent run — never call `wait`, sleep or poll for it. `send` (`threadId`, `text`) messages that child thread (idle starts a new run with the full prior conversation; busy steers the active run), `retry` (`threadId`, `text`) replaces the child's last user message and starts a fresh run from the truncated history (stopping an active run first and dropping queued messages), `stop` (`threadId`) cancels its active run and drops queued messages, and `history` (`threadId`, `limit`) reads its transcript.
- Custom graphs with cycles require `maxSteps` or `deadlineMs`, otherwise validation fails with `graph has cycle but no budget.maxSteps/deadlineMs`.

## Fleet placement

A run does not have to execute on the server's own machine. An execution profile — picked by thread, then the board rule that dispatched the issue, then the agent's `executionProfileId`, then the org default — selects one of its pooled hosts, optionally with container isolation. What you notice as the agent: the **host name in the Runtime section is the machine the loop actually ran on** and the environment says Host or Container for it; and placed/fleet runs lose parts of the surface — delegation (`agents_spawn`) requires the host run-control wiring, so on placed/fleet runs without it do the work inline or ask for a thread run, and there `load_tools` is always present even without `core`; `load_skill`/`skills_list` are present whenever skills are enabled. There is no tool to list hosts or profiles: you cannot enumerate the fleet; the owner manages placement in the WebUI (Infrastructure → Execution profiles), and `agents_manage` (action `update`) only patches `executionProfileId` by id.

## Waiting and signals

`wait` joins work that must continue in this run: a `map` fan-out, a one-time pause. It
can never observe a spawned child: a child is not a signal and its settlement does not
wake a parked run. To learn when something outside this run happens — a webhook, a
schedule, another issue settling, any run failing, a spawned child settling, a background
shell command finishing — do not park: create a trigger or a platform subscription
targeted at this thread, or spawn the child or start the background command, then end the
turn with plain text. The fire — or the child's settle report or the command's exit
report, injected as a steering message — starts a new run with the full thread history; on
a busy thread it queues and delivers when that run finishes. A message that arrives while
a run sleeps on `delayMs` wakes that run immediately (`cause: 'message'`) and steers the
message into it; a legacy signal wait still holds it until the signal resolves. Recipes:
the `automations` and `agent-creator` skills.

**Signal waits are DEPRECATED.** Do not use `wait({ signal })` for new work: it holds
the thread and its queued messages, and an automation event subscription
(`automation_create` without `addonId`/`kind`, `config.events`, target this thread) wakes
a new run with the full history instead. The text below documents the legacy signal mode
for runs that already park; new work uses timers or subscriptions only.

`wait` parks the run without graph nodes; it resumes into the same loop step. Every wake returns the structured tool result `{ resumed: true, timedOut: boolean, cause: 'signal' | 'timer' | 'respond' | 'message' }`: `signal` — the awaited signal settled (legacy); `timer` — the delay elapsed; `message` — a new thread message preempted the sleep; `respond` — a human reply resumed the run.

- `wait({ delayMs })` — plain sleep (1 ms–7 d), resumes with `cause: 'timer'`, `timedOut: false`, or early with `cause: 'message'` when a message arrives in the thread.
- `wait({ signal: 'issue:<issueId>' })` — **deprecated legacy**: resumes when the issue has no active execution
  (the dispatched run completed, failed or was cancelled). A question the worker asks
  (`needs_input`) does not resume it; a re-dispatch keeps the wait pending. The issue this
  run is itself dispatched to cannot be awaited — the tool refuses with a finish-the-turn
  message, because that execution settles only when this run ends. Replacement: a
  subscription on `platform:issues:execution-settled` with `filters: '{"issueId": "<issueId>"}'`.
- `wait({ signal: 'deploy:done' })` — **deprecated legacy**: free-form keys no longer have a firing tool; use an event
  subscription (or add-on trigger) for the event that actually signals completion.
- `timeoutMs` bounds every legacy signal wait (default 30 min, max 7 d); on expiry the run resumes
  with the tool result `{ resumed: true, timedOut: true, cause: 'timer' }` — the loop continues,
  the run does not fail. Report the timeout instead of waiting silently.
- Legacy fires are sticky per org: if the signal fired before you parked, you still resume on the
  next reconcile tick (≤ 1 s). A signal cannot be "un-fired"; use a fresh key for the next
  occurrence (e.g. `deploy:2026-01-07`).
- Legacy unknown keys are not an error: they simply wait for the timeout. Latency after a wake is
  at most one reconcile tick; `issue:` signals also wake instantly via the settle event.

## Waking other threads (`threads_wake`, `threads action "inbox"`)

`threads_wake { threadId, text (1..8000), dedupKey? }` (a threads tool) puts a message into
another thread's agent inbox — the same queue trigger fires use. It never interrupts a tool
call or model step in progress. Delivery states by target thread state:

- thread idle: a new run starts now → `{ status: 'delivered', runId }`;
- a run is active: the message is queued and delivered when that run finishes →
  `{ status: 'queued', reason: 'active_run' }` (a run parked on a human ask reports
  `reason: 'pending_ask'` instead);
- the thread is parked in `wait`: the message is delivered after the wait resolves, not
  into it;
- the same `dedupKey` again: nothing enqueues → `{ status: 'coalesced' }`. `dedupKey`
  (1..128) is permanent per thread — the same key enqueues at most once, ever — so it is
  the safe retry handle; without a key every call enqueues. For a recurring wake put the
  date in the key (`daily-2026-12-01`), otherwise later days coalesce into the first.

Group threads are rejected: there you address the agent in the group chat.
`threads action "inbox" { threadId?, limit ≤100 }` lists the undelivered items of a thread in FIFO
order (default: this chat); `{itemId, text, origin, targetRunId, clientEventId, queuedAt}`: items with a
`targetRunId` steer that run at its next safe point, the rest are delivered as new input
when the thread drains; delivered items disappear from the list.

## Wake event blocks (`<event>`)

Issue fires, automation trigger fires and background-agent reports enter a thread as user
messages that wake the agent. All of them share one machine-readable format, an
`<event kind="...">` block. Attributes: `kind` (`issue` | `trigger` | `background` |
`schedule` | `webhook`), optional `source` (board name, add-on id, agent name), `code`
(issue id, trigger id, spawn id), `status` (issue status; `finished`/`failed`/`stopped`
for background reports), `badge` (issue fire reason, trigger label), `at` (ISO timestamp).
Sections: `<title>` (one-line subject), `<field label="...">` (payload chips, optional
`href`), `<body>` (markdown or JSON payload), `<instructions>` (what the owner asked the
agent to do), `<note kind="output|failure">` (pre-run script results). Section text is
raw except reserved tags (`<event`, `<body`, `<field`, …), which appear as `&lt;`;
attributes and field values are XML-escaped. The WebUI renders the same block as a colored
card with the identical fields. Older threads may still carry the pre-unification dialects
(`<issue>`, `<trigger>`, `<schedule>`, `[webhook:...]`, plain "Background agent … finished"
text): same semantics, but new code never emits them.

## The host event bus

Each org has an in-process event bus carrying namespaced events, `namespace:domain:event`.
The `platform` namespace is reserved for the host catalog — run lifecycle
(`platform:runs:started|finished|failed|parked|cleared`), `platform:issues:changed|deleted|execution-settled`,
`platform:approvals:requested|decided|cancelled`, `platform:threads:created`, and
apps/accounts/addons/config/permissions/dashboards lifecycle plus `platform:sources:changed`
(source registry changes and file changes inside a locally materialized source:
`kind: "fs"` with `fileKind: create|change|delete` and `changedPath`; authoritative list:
`apps/server/src/app/domain/events/host-event-catalog.ts`, with payload titles,
descriptions and the per-event dedup hints).
Add-on events are namespaced by the add-on id: `${addonId}:${domain}:${name}`. Declaration
is the only door: an `event` contribution in the manifest admits the name to the catalog,
an undeclared emit is dropped with a server warning, and events of a disabled add-on are
listed as unavailable and never fire a subscription until it is enabled again.

Agents consume it through the `automation_*` tools without any add-on:
`automation_logs` (`action: "events"`) lists the catalog (`{ name, source }` plus `title`/`description`
when declared, platform or add-on),
`automation_create` without `addonId`/`kind` creates a platform `subscription` (config
`{ events: comma-separated glob patterns, filters? }`, target = thread wake or notify
channel), and `automation_logs` (`action: "fires"`) reads the per-fire journal (7 days):
`{ instanceId, runKey, outcome, reason, runId, title, summary, firedAt }` with outcomes
`fired`/`queued`/`notified`/`script-only`/`script-running`/`failed`/`suppressed`. A
subscription to a busy thread journals `queued` and serializes through the thread queue
above; `script-running` means a detached script job was accepted and is still running
(read `automation_logs` with `action: "script_runs"`); it settles to `fired`/`script-only`/`failed`. Full
recipe: the `automations` skill.

## Sandboxed children

A spawned delegate is a one-shot worker with no interactive user. In one list:

- **Can**: call the tools in its own `tools` allowlist, load its granted `skills`, use its own `mcpServers`, read and write inside the run root according to its gate map, and return a final text report. It inherits the parent's effective shared sources and levels; `sourceIds`/`sourceLevels` may only narrow them, and `workspace` changes the run root within the parent's readable access.
- **Cannot**: `ask_user` directly or start its own interactive approval; a permission `ask` pauses the child and posts an approval card in the owning thread (approve resumes it, deny makes the call skip; no live owner run settles it with `delegated_ask`); `wait`, `map` and other interactive tools; shared-state writes (`plan` actions `save`/`item_update`/`delete`, `pin` actions `set`/`remove`); the entire `agents` pack/group (nesting ban) — `agents_*`, `modes`, `modes_list`, `mode_presets`, `tools_catalog` and `agent_change_*`, including `control:spawn` and `control:interrupt`; and file reads outside the run root without a pre-existing allow rule (a path ask goes through the owning thread; edits outside allowed roots are denied outright). `agents_handoff` is not a sandboxed child — it hands the thread to another top-level agent with its own grants, and is forbidden inside a sandboxed run.
- A child's final message arrives in the parent thread as a settle report on the next parent run; it cannot ask questions back. For `agents_spawn` children the report carries the closing body (possibly truncated); read the full transcript with `agents_spawn` action `history` and `threadId` — do not call `agents_run` (that board is only for in-thread `spawnId` background children). For in-thread background children the settle report can carry `error`, `blocked`, `caps`, `effects`, `toolUse`, `budget`, `usage` and the closing report; `agents_run` action `status` with `spawnId` additionally returns `quota` and full `output` when settled.

## Errors you will see

Every API error follows one contract: `{ statusCode, errorCode, message, path, timestamp, traceId?, details? }`. Validation failures are `400 VALIDATION_ERROR` with `details.issues`. Domain rejections (for example the subagent nesting ban: `tool "X" is forbidden for subagents`) surface as typed errors with explanatory text. On a denied or failed tool call: report it, adjust, retry differently — never retry the identical call blindly.

## Why a tool call "was denied"

Five causes, in rough order of frequency:

1. The tool is not available in this run. `runtime-unavailable` means the host/fleet does not provide it or the sandbox removed it; `permission-denied` means the policy denies it for this run; `deferred` means call `load_tools` with the exact name first. Deliver the partial result and state the exact blocker for runtime-unavailable/permission-denied, or load a deferred tool; sandbox-hidden tools are the parent's to run. A tool that is simply not granted is an owner decision (it is not in your Tools section and `tools_catalog` does not list it) — name the gap and ask the owner if the task truly needs it. These are boundaries, not bugs: do not retry the same call or substitute another tool.
2. The tool policy gate is `deny` in the effective permission map (agent definition, mode preset, or per-call grant). Policy keys are `tool:<toolName>` and, for tools with a flat `action` parameter (static `action.enum` or a dynamic free-form action like `automation_action`), per-action overrides `tool:<toolName>:<action>`; an action override beats the tool policy in both directions. An explicit `deny` lands as `permission denied: <policy key>` and emits `PermissionDenied`; `ask` uses the key as the approval operation label. An explicit `allow` skips the permission ask for that call but never lifts a hard deny (sandbox limit, file/shell rule, mode disable or callGate deny). Without an explicit key, defaults derive from tool metadata: reads `allow`, mutating tools `ask`.
3. The gate is `ask` and the run is a sandboxed subagent — the answer is `denied in subagent context`, since there is no interactive user. (`map` workers are text-only and cannot call tools at all.)
4. The gate is `ask`, the owner declined, or a `PermissionRequest` hook blocked it.
5. The tool writes shared state (`plan` actions `save`/`item_update`/`delete`, `pin` actions `set`/`remove`) from a child, which is always refused.

Plan items may carry an optional free-form `subagentRole`: a role hint (`explore`, `coder`, `verifier`, `general`) or the exact agent/subagent name handling the task. It is metadata for the brief/Inspector, not a runtime binding.
