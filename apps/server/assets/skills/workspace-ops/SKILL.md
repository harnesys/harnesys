---
name: workspace-ops
description: Set up and run a harnesys workspace - agents, tools, skills, schedules, memory, and delegation through spawn and handoff
when_to_use: "For workspace-level operations: configuring the agent catalog, tool grants, schedules, memory roots; delegating multi-agent work; verifying workspace state"
---

# Project Operations

Operate a harnesys workspace as a whole: inspect it, configure agents and their runtime, build memory, schedule recurring work, and get tasks done through other agents. Agent definitions, graphs, and node semantics are covered by `agent-creator`; this skill is the operator view above them.

## Project layout

Project state lives in the org directory, not in a `.harnesys/` folder inside the workspace: `~/.harnesys/orgs/<orgId>/` holds `org.db`, `mcp.json`, `skills/` and `plugins/`. The default source folder is chosen at organization creation; when left empty it lives under `~/.harnesys/data/orgs/<orgId>/sources/Workspace/`. Organization settings (timezone, models, toolchain, delivery, VCS) are rows in `org.db` (`org_settings`); `settings.json` there is a legacy file read once during migration. The full on-disk map is the `harnesys-system` skill, `references/data-layout.md`; do not invent paths from memory.

Skills are composed at run time from five registries — system, host, org, plugins and connected sources — with later registries winning on a duplicate `name`. The canonical roots, precedence and grant model are in `harnesys-system`, `references/skills.md`; the Skills page reload (`POST /orgs/:orgId/skills/reload`) re-scans without a restart. Installing a skill never grants it: the name must also be in the agent's `skills` allowlist.

## Inspect before any change

```bash
agents_list            # { agents, subagents }: top-level agents plus this agent's own delegates; scope:"org" | "subagents" | "all" narrows
plan_get
pin_list / memory_list / knowledge_search "topic" / threads_search "query" scope=org
list_dir <path> ; load_skill <name>   # skill bodies come from the registry, not a guessed path
```

Cite the exact output or file path in your brief.

## Configure agents

Before creating anything, check what exists (`agents_list`). Creating a new top-level agent needs a reason: a missing handoff target with a durable role. One-shot research goes to spawned delegates, never to a new top-level agent.

When creating (`agents_create`/`agents_create_subagent`) or reviewing an agent:

- `name`, `role`, `instructions`, `tools` (required)
- `tools`: exact tool names from `tools_catalog`, not group names. Call `tools_catalog` first and list only what the role needs (2-5 is a good target). The host resolves every name to what grants it; a name nothing grants fails with the nearest matches, and host/MCP/core names outside the catalog are accepted and echoed in `unverifiedTools`.
- `skills`: names from the registry; a name that does not exist does not fail creation — it simply never loads, so confirm it before granting.
- `mcpServers`: server IDs registered in this org (`mcp_list`), not paths in a config file
- `budget`: omit `graph` and the host builds the default ReAct loop with `budget: { maxSteps: 50, policy: "ask" }` when budget is omitted. Custom cyclic graphs require `maxSteps` or `deadlineMs`; `policy` is `ask` or `error`; subagents use `error`.

The `tools` array is the whole grant. Once it is set, a later upgrade cannot add a tool through `agents_update`; use `agent_change_set` (self changes need self-administration enabled; another agent needs its owner approval) or the project UI. `disallowedTools`, mode lists, permission denies and the sandbox all win over the allowlist. `tools: []` is a valid empty allowlist: no project or host tools, while core tools and core services (`load_tools`, `load_skill`, `Skill`) stay when `core` is on, except interactive tools the sandbox removes. The tool catalog by group is maintained in one place: the `harnesys-system` skill, `references/tools.md` (load with `load_skill`); `tools_catalog` reports the live list for this deployment.

For a missing tool, call `tools_catalog`: a name it does not list is not granted by this deployment, so report the gap or ask the owner rather than retrying. `load_tools` returns withheld names under `unavailable` with the exact cause in `unavailableReasons`: `runtime-unavailable` is a host/fleet or sandbox limit and `permission-denied`/`not-granted` are policy — none are retryable; `deferred` needs loading by exact name. Do not treat these as bugs, retry the same call, or substitute another tool.

## Optimize an agent with Eval Lab

When the owner asks to tune an agent (for example: "make the coder reach parity with OpenCode, cheaper and better") run the Eval Lab loop instead of guessing settings:

1. **Find the baseline.** `agents_list` / `agents_get` for the target agent id and current model, tools, skills, packs, permissions and instructions. `eval_list_presets` and `eval_list_suites` show built-in/custom suites; `eval_get_preset` / `eval_get_suite` reveal the exact cases, criteria and scoring.
2. **Check external competitors.** `eval_list_runners` shows whether `opencode`/`codex` is available using the organization's Toolchain PATH (including extra PATH directories and command overrides); `eval_list_runner_models { runnerId, query? }` returns model ids plus `variants`/`efforts`. Use the exact ids in an external target (`{ kind: "external", runnerId: "opencode", model: "provider/model", variant: "<effort>" }`; for codex use `effort`).
3. **Make the task mirror real work.** Prefer an existing suite, or `eval_fork_preset` / `eval_create_suite` with repo-relevant prompts, fixture files or workspaceRef, deterministic criteria (command, file_changed, test contains) and a judge rubric when quality is subjective. Adjust tasks with `eval_create_suite_version { suiteId, baseVersion, definition }`.
4. **Create candidate columns.** `eval_create_variant` from `{ kind: "agent", agentId }` with one focused patch per candidate (instructions, model, skills, tools, packs, configPatch, defaultModeId, effort). Keep changes isolated so the result attributes the win; iterate from the best variant via `{ kind: "variant", variantId }` + patch. Compare several coder variants and at least one external runner column in one experiment via `eval_create_experiment { title, suite, variants: [...], participants: [...] }`; use `label` so columns stay readable. Use `repeatCount` 2-3+ when stability matters, `iterationOfBenchId` to link rounds, and `start: false` + `eval_add_participant`/`eval_update_participant` when configuring a draft.
5. **Run and wait.** `eval_start_experiment` (or create with default start), then `eval_wait_experiment { benchId, timeoutMs: 60000 }` repeatedly until `timedOut: false` (or `eval_get_experiment` for a snapshot). Use `eval_compare_variants` for per-case outcomes and deltas (success rate, mean score, cost, steps, wall time, tool errors). Note cost `basis`/`coverage`: missing/notional cost is not proof of cheapness.
6. **Diagnose and adjust.** `eval_get_experiment { includeTrials: true }` lists trial ids; `eval_get_trial_trace` shows failing criteria, diagnosis hints and the event timeline. Fix one cause per new variant round (too many steps/tools, wrong tool, context blowup, prompt gap, model/effort too low). Retry only genuinely flaky trials with `eval_retry_trial` / `eval_run_participant`; rerun a full round with `eval_rerun_experiment`. Stop when the best variant beats or matches the baseline/OpenCode on success rate and score at acceptable cost/steps, with stable repeats.
7. **Record and apply.** `eval_set_verdict { benchId, outcome: "winner", winnerParticipantId, notes }` records the decision. Retrying or rerunning any trial resets the verdict to pending and clears its notes, so set the verdict again on the new results. To apply the winner to the real agent, call `eval_promote_variant` with `target { kind: "existing", agentId }` (or `new`) and `confirm: true` **only after the owner confirms**; the call asks for owner approval and updates the agent only after it is granted. Report the experiment deep link, winner, deltas, promoted agentId and what remains unverified.

Rules: variants are immutable — never edit one, always create a new variant from the previous. `eval_*` experiment/suite/variant calls change eval data only; `agents_update`/`agent_change_set` remain the path for non-Eval manual agent edits. Never fabricate scores: if a trial is pending or failed, report it and trace the failure.

## Memory and knowledge

- `memory_write`: curated semantic fact, `scope: session` or `long`; store several facts in one call with `facts: [{scope, text, key?}]`; `supersedes` replaces old ids in the same write
- `memory_search` / `memory_get`: find facts by topic and read one in full; injected memory is an index (key, first line, age, access count), not full text
- `memory_merge`: merge several facts into one keyed fact and supersede their ids in one call
- `memory_list {compact: true}`: curation rows (id, key, size, age, access count, embedding state, first line) without full-text dumps
- `pin_set`: persistent rules for all agents (conventions, forbidden patterns, budget policies); keep focused, max 32 items; batch with `pins: [{key, text}]`
- `knowledge_search` / `knowledge_read`: search the indexed corpus, read a hit by id; the index is built from knowledge roots, not from a write tool
- `threads_search`: past thread transcripts, read-only (`scope: thread` for this chat, `scope: org` for the project)

Verify memory state after any change (`pin_list`, `memory_list`, `knowledge_search`, `threads_search`).

## Automations

Recurring and event-driven runs are trigger instances: installed add-ons provide their kinds, and the host itself offers a platform `subscription` kind (Event subscriptions bullet below). The host stores each instance with its agent, thread, permission mode, workspace, instructions, config and pre/post scripts. The `automation_*` tools manage every kind without per-add-on tools.

- `automation_kind_list` returns each kind with its `configFields` (type, required, options, help, visibility). Build `config` from that schema; the host rejects missing required fields and values outside the options.
- `automation_list` and `automation_get` show instances and their target. `automation_create` takes `targetKind`: `current` (this thread and you), `new` (a dedicated chat thread created for `agentId`), `existing` (`threadId` whose members already include `agentId`), or `notify`; several instances may share one thread as long as they carry the same workspace (or none), and their fires serialize through the thread queue. For a pack use `automation_create_many`, and give each item a `clientKey` so a retry returns the stored instance instead of a duplicate.
- `automation_update` patches label/config/instructions/enabled/target. Passing `scripts` alone updates only the scripts; `scripts: {}` clears them. Retargeting requires the target agent to already be a member of the target thread (personal threads hold exactly one agent); `targetKind: "notify"` switches to a channel+recipient notification instead. `once: true` makes it one-shot: the instance archives itself after the first accepted fire. Use `automation_archive` instead of deleting when the row should stay auditable; `automation_list { archived: true }` reads the archive, `automation_unarchive` restores, and `automation_delete` is the permanent step.
- `automation_set_enabled` pauses or resumes; `automation_delete` requires `confirm=true`.
- An instance can carry **pre/post scripts** with a gate. The pre script runs before the fire limits and can suppress the run (`exit 2`, unmatched gate, or a failed command under `skip-run`); the post script runs after the run reaches a terminal status (`always | success | failure`). Their `pwd` is the instance workspace. Debug with `automation_script_runs` and `automation_script_test`.
- Instances created by an add-on from its own config (repo events, mail, chat feeds) are listed by `automation_list`; edit their scripts and config with `automation_update`.
- Kind-specific operations (`status`, `test`, `deliveries`, `rotate_secret` and similar) are actions declared by the trigger kind: discover them with `automation_kind_list`/`automation_get` and invoke them with `automation_action`. Do not expect add-on-specific trigger tools; the `automation_*` tools are the single surface.
- **Event subscriptions** sit next to schedules and need no add-on: read the catalog with `automation_events` (names are `namespace:domain:event` — `platform:issues:*`, `platform:runs:failed`, plus declared add-on events like `harnesys.scheduler:schedules:missed`), then `automation_create` without `addonId`/`kind` with `config { events: "comma-separated glob patterns", filters? }` and a thread target (wakes with the event payload; busy → queued, and a sleep wait in that thread is preempted immediately) or a notify target (`channel` + `recipient` instead of `threadId`: `inbox`, `telegram`, `email`, `webhook`). The inbox recipient is `{}` (org notice), `{actorId}`, `{departmentId, targetKind: "department-lead"|"department-members"}`, or `{targetKind: "org-role", role: "owner"|"admin"}`; unresolved targets fail with the fix named. `automation_fires` shows the 7-day journal: outcome `fired`/`queued`/`notified`/`script-only`/`script-running`/`failed`/`suppressed` with the reason (`script-running` = a detached script job is still running; its result is in `automation_script_runs` and the entry settles to `fired`/`script-only`/`failed`). Call `automation_events { name }` to read the event's `payload` schema before writing a filter.
- `wait` joins work inside one run (a `map` fan-out result, a one-off `wait(delayMs)`) and is never a way to await a spawned child or a background shell command: their completion enters the thread as a message (steering while live, a new run when idle), and a sleep wait is preempted by it. It exists only on top-level runs — a sandboxed delegate cannot park. Its signal mode is deprecated: to react when an external event happens, create the trigger/subscription targeting this thread and end the turn — the fire wakes a new run. Automations are for recurring or next-session fires.

## Delegate

Decision rule: research (read-only, parallel) goes to `agents_spawn` delegates; ownership of a thread goes to a top-level specialist via `agents_handoff`; a note to a colleague's existing thread goes to `threads_wake` (below) without touching ownership.

Spawn (delegation):

- Resolve the target from `agents_list` first; `agentId` must be an exact id, unique prefix (8+ chars), or name. Ambiguous or unknown fails.
- Provide complete input in `{ messages: [{ role: "user", content: "..." }] }` format. Children run sandboxed: no user asks, no approval-gated tools, no spawning further children, no `control:interrupt`/`wait`/`map`, and no `plan_*`/`pin_*` writes. The full allow/deny list is in `agent-creator` §5 and the `harnesys-system` runtime reference.
- Delegates inherit your effective shared sources and their levels; the child's own record can only clip them. `sourceIds`/`sourceLevels` narrow further — an id outside your sources or a level above yours fails. `workspace` moves the child run root (not just cwd): `inherit` (default), `thread`, `source`/`worktree` with an optional `subpath`, or an absolute existing `folder`. The final path must exist, be a directory, and be readable by you; a `folder` must also be outside protected roots. The child can never exceed your file access; a container-isolated parent accepts only paths inside its mounted primary/thread directory.
- Children cannot answer asks: their budget needs `policy: "error"`, and their definitions must not include tools from the `agents` pack/group (agents_*, modes_*, mode_presets_*, tools_catalog, agent_change_*; nesting ban).
- Spawns always run in background: the call returns started handles immediately; a settling child's report enters this thread as a steering message and wakes a new run — end the turn after spawning (or continue independent work); never call `wait`, sleep or poll for a child. Full child output comes from `agents_status` (`spawnId`, `output: true`).

Handoff (ownership transfer):

- `agentId` must resolve to a top-level agent; the host rejects handoff onto spawn delegates.
- Input usually passes messages plus accumulated state. The run rebinds to the target definition and continues from its `core:start` with the parent's messages; the limits come from the target's stored `budget` (the same run, counters keep their values).

Wake a colleague (threads_wake):

- `threads_wake { threadId, text, dedupKey? }` (a threads tool) posts into another thread's queue and never interrupts a step in progress: an idle thread starts a run now (`delivered` + `runId`), a busy one or a thread parked in `wait` gets it after the run finishes or the wait resolves (`queued`). `dedupKey` is permanent per thread — the same key enqueues at most once, ever — so a retry with the same key is safe; for recurring wakes put the date in the key, otherwise later days coalesce into the first. Group threads reject wakes; address that agent in the group chat. Read what is still pending with `threads_inbox`.
- Use it to hand a fact or a request to the colleague who already owns the thread; use `agents_handoff` only when you are giving up the current thread, `agents_spawn` for throw-away research.

State accumulation:

- `control:assign` with `patch: { key: Expr | literal }`; expressions read slots (`$input`, `$state`, `$output`, `$resume`).
- For concurrent writes to the same slot set `state.reducers` (`replace` vs `merge`) to avoid race conditions.

Track execution with the plan tools: each step names an owner and exit criteria; update statuses with one batched `plan_item_update` (`items` array) after each round. Re-spawn children with sharper questions rather than repeating the same prompt.

## Verify after changes

1. `agents_list` - agents exist with the intended `tools`, skills and graph
2. Automations screen (or the installed automation tools) - correct cron, target thread/agent and instructions
3. `plan_get` - plan state if the plan tools are in use
4. `pin_list` / `memory_list` / `knowledge_search` / `threads_search` - memory state
5. Skills page / `list_skills` and `mcp_list` - registry state; `read_file` / `shell` - file-level check of the actual workspace files

## Anti-patterns

| Anti-pattern | Correct approach |
|---|---|
| New top-level agent for one-shot research | `agents_list`, then `agents_spawn` a delegate |
| Creating or spawning without checking `agents_list` | Always list first; reuse by id or name |
| Creating an agent without `tools` or without `tools_catalog` | Pass 2-5 exact tool names from `tools_catalog` |
| Spawn with ambiguous `agentId` or incomplete input | Exact id/prefix/name; full task in input, children cannot ask back |
| Handoff to a delegate or unknown agent | Handoff only to top-level; spawn delegates |
| Cyclic graph without `budget.maxSteps`/`deadlineMs` | Set the budget; `policy: "error"` for subagents |
| Binding triggers with divergent workspaces to one thread | Instances on one thread must share the same workspace (or none); the host rejects the create with 422 |
| Polling another thread with repeated `threads_history` calls | `threads_wake` with a stable `dedupKey` (or an event subscription); the queue delivers without interrupting |
| Parking a run in `wait` (especially its deprecated signal mode) to learn when an external event happens | Create the trigger/subscription targeting this thread and end the turn — the fire wakes a new run |
| Sleeping or polling in `wait` for spawned children | End the turn or continue independent work; each settle report steers in and wakes a new run — `wait` cannot observe a child |
| Changing the workspace without verifying afterwards | Run the verify list above |
