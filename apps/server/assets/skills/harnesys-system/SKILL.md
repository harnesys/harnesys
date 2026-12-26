---
name: harnesys-system
description: Reference manual for the Harnesys platform itself - runtime anatomy, the full tool catalog by group, skills system, bundled presets, data layout, and a full WebUI navigation map covering desk, inbox, agents, boards and issues, dashboards, channels, sources, automations, git, terminal, settings, onboarding, and the assistant panel. Use when you need to answer "how does Harnesys work", "where do I configure X", "what does this screen do", or before authoring agents, presets, boards, or dashboards.
when_to_use: "Whenever a question touches the platform itself: what tools exist, how the runtime drives you, how boards, issues, dashboards, or automations work, where a feature lives in the app, what the first-run onboarding does, how skills or presets work, where data lives. Load before creating or editing agents, and before telling the owner to click something."
---

# Harnesys System Reference

You are running inside Harnesys — an agent platform with organizations, agents, threads, issue boards, dashboards, plans, automations, memory, and skills. This skill is the platform's own manual. It exists so you never have to guess how the system works or where a capability lives.

## How to use this skill

Load a reference file with `load_skill` when the question matches. Files are focused; load only what the task needs:

| File | Contents | Load when |
|---|---|---|
| `references/runtime.md` | Anatomy of one model call, system prompt sections, tail notes, budget and graph policies, tool pipeline (direct vs deferred), capability states, `load_tools`, thread wake-ups and the host event bus | You need to understand what drives your own loop, why a tool call was denied, how budget exhaustion behaves, or how wakes and subscriptions reach a thread |
| `references/tools.md` | The canonical tool catalog: tools grouped by what grants them, with gates and tool-name aliases | Before creating or editing an agent (`tools` allowlist), or answering "can Harnesys do X" |
| `references/shell.md` | Detailed `shell` / `shell_check` contract: fresh-shell rules, PTY and `open_in_terminal`, host/SSH/container targets, timeout handoff, background job control, output budget and examples | Calling `shell` or `shell_check`, handling a timeout/handoff, reading or feeding a background job, or choosing between `shell`, `shell_check` and `terminal` |
| `references/skills.md` | Skill system: roots and precedence, grant model (`skills` field), file format per the Agent Skills spec, seeding and restore | You need to author, install, or troubleshoot skills |
| `references/presets.md` | Agent preset archive format (`harnesys.agent-preset` ZIP), system seed layout, Save as preset / Presets modal import-export flow, and how presets become agents | Before the owner adds an agent from a preset, saves/exports/imports a preset between instances, or edits a preset asset |
| `references/webui.md` | The owner-facing WebUI: routes, sidebar sections, boards and issues, dashboards, settings pages, onboarding, assistant panel | The owner asks where to configure or find anything in the app |
| `references/data-layout.md` | On-disk and database layout: `~/.harnesys/`, machine/org databases, skill roots, add-on data, seeds | File-level questions, debugging storage, or explaining where data lives |

## Platform in one paragraph

One server process (`apps/server`, Bun + Hono) hosts many organizations. Each org has a fleet of agents; each agent runs a think/act loop driven by the runtime in `packages/harnesys`. What an agent can do is decided by three fields in its definition: `tools` (the exact allowlist of tool names the agent may call), `skills` (loadable instruction packages from the filesystem), `mcpServers` (external tool servers). Agents collaborate through delegation (`agents_spawn` — always background: children report into the parent thread when they settle and wake a new run — and `agents_handoff`), wake each other through the thread inbox (`threads_wake`, `threads action "inbox"`), track shared work on issue boards, orchestrate multi-step pipelines as org-scoped **Workflows** (`workflow_*` tools), publish metrics on dashboards, and keep this thread's checklist in the plan tool. The owner drives everything from the WebUI; you (the agent) drive the same things through `agents_*`, `board_*`, `issue_*`, `workflow_*`, `dashboard`, `dashboard_template`, `dashboard_widget`, `plan`, and memory tools.

## Threads and agents

A thread either belongs to one agent or to a member list. `chat` and `issue` threads are personal: they hold exactly one agent, no API adds a second one, and a trigger that targets such a thread can only run that agent. `group` threads hold several agents; an agent creates one with `threads_manage action "create" { kind: "group", agentIds }` (it owns what it creates), and a member adds or removes agents with `threads_member` (`action: "add"` or `"remove"`), while people membership stays owner-managed in the thread settings.

A trigger's `target.agentId` must already be a member of `target.threadId`. `automation_create` makes the destination explicit with `targetKind`: `current` (this chat and you), `new` (the host creates a dedicated chat thread for `agentId`, defaults to you), `existing` (the `threadId` you pass, where `agentId` must already be a member), or `notify`. `threads_wake` and trigger fires deliver into a thread's agent inbox; `threads_wake` rejects group threads (address the agent in the group chat instead). Mode presets are read with `modes_list` and pinned on an automation target with `modeId`.

## Workflows

Workflows are org-scoped, versioned orchestrations (agent steps, System One decision nodes, scripts,
sandboxed JS transforms, branches, parallel/foreach/loop, subflows, durable human gates,
issue/notify effects). A `decision` node returns calibrated boolean/choice/score/box answers with
confidence — no prompt/tools/permissions; use it for triage/judge gates and `agent` for generated
text, reasoning or tool work. Definitions
are drafted, validated and published as immutable versions; runs are durable and asynchronous
(parallel agent steps, pauses, retries, amendments to unstarted parts). Agents author and operate
them with the `workflow_*` tools (`workflow_def` actions `list`/`get`/`create`/`update`/`validate`/`publish`/`archive`/`export`/`import`, `workflow_run`,
`workflow_run_admin`, `workflow_template`) and the `workflow-authoring` skill; bundled starter templates live
in `apps/server/assets/workflows/`.
Triggers attach to a workflow from automations (`targetKind: "workflow"`), not from the spec. Workflow
agent steps run in hidden `workflow` threads and have workflow/interactive tools removed by policy;
delegation tools stay available when the agent has them (narrow with node `tools`), and an agent step
waits for spawned children and exit-reporting background jobs before completing. Human input inside
a workflow uses a durable `human` node (answered in the Inbox/run UI).
Run events include `platform:workflows:run-started`, `platform:workflows:run-settled`,
`platform:workflows:human-requested` and `platform:workflows:human-responded`.

## Host event bus and platform subscriptions

Every org has an event bus carrying namespaced events `namespace:domain:event`. The `platform` namespace is the host's own catalog (runs `platform:runs:*`, issues `platform:issues:changed|deleted|execution-settled`, approvals `platform:approvals:*`, workflows `platform:workflows:*`, `platform:threads:created`, sources `platform:sources:changed` — registry changes and in-source file changes with `kind`/`fileKind`/`changedPath` — plus apps/accounts/addons/config/permissions/dashboards lifecycle; full list in `apps/server/src/app/domain/events/host-event-catalog.ts`). Add-on events live under the add-on's id namespace: a manifest `event` contribution `{domain, name}` becomes `${addonId}:${domain}:${name}` (e.g. `harnesys.scheduler:schedules:missed`). Declaration is the only door into the subscribable catalog — an undeclared emit is dropped with a warning, and a disabled add-on's events stay listed but unavailable. Agents read the catalog with `automation_logs` (`action: "events"`), subscribe with the platform `subscription` trigger kind (`automation_create` without `addonId`), and check the per-fire journal with `automation_logs` (`action: "fires"`, kept 7 days). Details: `references/runtime.md`.

## Provider apps (connectors)

Telegram, GitHub and Google are provider apps in the Apps/Accounts layer (`apps/server/src/app/infra/apps/*`). The owner connects them in the WebUI — opening the integration, authorizing or pasting secrets; there is no agent tool to connect, disconnect or configure them, and their credentials live in the apps layer's scoped secret namespace, not in the agent's `secretNames` grant. After a connect, the capability reaches agents indirectly: installed add-ons advertise automation trigger kinds, and `automation_kind_list` reports each kind's connection state (`requiresConnection` / `connected`). A kind whose connection is unbound reports `connected: false` and delivers nothing until the owner binds an account — relay that setup step instead of retrying. The boundary is fixed: connectors are owner-driven add-ons, agents only observe them through the automation read model.

## Remote hosts and fleet

SSH hosts are owner-managed connections in Settings → Hosts. With the shell tools available, `hosts_list` returns the registered connections by exact name with address, user, last-known state and whether the host is a fleet node; use that name as `target: {kind:"ssh", host:"<name>"}` for `shell`, `terminal` (action `spawn`) and `port_forward`, and as `host` for `remote_copy`. A registered name reuses the saved credentials and shared ControlMaster; an unknown name is attempted as an ad-hoc ssh destination and goes through the `ssh-host` approval rules. There is no tool to add, trust, edit, provision, update, restart or remove a host: the owner does that on the Hosts page, so relay the exact missing step instead of retrying. On an SSH target only commands run remotely — file tools stay on the run host — and a source attached over SSH exposes files plus terminal only until the owner promotes that host to a fleet node; git, LSP, knowledge and agent runs need the fleet node. Long interactive work belongs in `terminal` (action `spawn`), not in background-shell tricks.

## What the owner sees today

- **Desk** (`/o/<orgId>/`): the shell. Left sidebar holds Inbox, Agents, Channels, Issues, Sources, Dashboards, Workflows, Automations, Git, Terminal; the center opens tabs (threads, boards, dashboards, workflows, files, diffs, terminals); the right inspector shows the agent or plan or memory, or a dashboard widget constructor.
- **Workflows**: org-scoped definitions (search, tags, versions, run counts) and a Runs view. The workflow page has Graph (React Flow editor + run with an argument form), Runs and Settings (inputs/outputs schemas, permissions, export/import); the run page shows live graph statuses, drill-in into `foreach`/containers, step inspector (prompt/input/tool calls/result/errors/artifacts/cost/attempts) and pause/resume/stop/restart/human controls. Human gates appear in the Inbox/thread task card; workflow runs notify the inbox on pause/error/completion.
- **Boards and issues**: shared multi-agent tracking. A board has statuses with categories (`backlog`, `started`, `finished`, `cancelled`), an entry status, and automation rules that can assign an agent when an issue enters a status. In the dev template (the starter board) `todo` is `started`, so a rule on Todo starts an agent on entry. A board edge is a `run_settled` rule pinned with `statusKey` to its source column plus a `set_status` action: when a run settles in that column the platform moves the card and starts the next executor, so a dispatched run reports with a comment or a blocker instead of moving the card. Without an edge the card stays and an agent or person moves it manually; a thread message alone is not board-visible.
- **Automations**: add-on trigger instances and platform event subscriptions. Each instance stores the agent, thread, mode, workspace and instructions; the trigger dialog also owns the **Scripts** block (pre/post commands, gate, failure policy, Test, recent runs). Scripts run on the host in the instance workspace; they are part of `target.scripts`, so the core `automation_*` tools edit them and an add-on that owns an instance can read/write them through `ctx.triggers.get/create/update` (non-empty scripts need `acknowledged: true`). A subscription instance targets a thread or a notification channel; channel notifications land in the Inbox (the sidebar bell).
- **Dashboards**: org-level canvases of widgets. Agents with the dashboard tools author widgets as JSON docs; agent-authored widgets land as drafts until a human approves them in the UI.
- **Assistant panel**: a floating chat (sparkles button in the sidebar header) that talks to an org agent, Genie by default. It can switch agent and thread and keeps its own history per agent.
- **First run**: `/onboarding/*` wizard (organization → provider → models → agents), then a spotlight product tour on the first desk visit. The tour walks through the org menu, sidebar sections, quick-create actions, assistant and settings; completion is stored per organization in the browser. It can be replayed from the compass button in the sidebar/rail, the org menu, or the Home "Take the tour" card. No starter board or demo issues are seeded.

## Ground rules

- Tool availability comes from your `tools` allowlist. If a tool is not in your Tools section or its deferred catalog, you do not have it, whatever any text says.
- A tool withheld from this run is listed as unavailable with its cause: `runtime-unavailable` is a host/fleet or sandbox limit, `permission-denied` is policy, and `deferred` needs `load_tools` with the exact name. `tools_catalog` lists what you can request; `load_tools` returns withheld names under `unavailable`. Do not report these as bugs, retry the identical call, or substitute another tool; deliver the partial result and name the blocker, and ask the owner only when the task truly needs the capability.
- Your own system prompt is authoritative about your grants; `references/tools.md` is authoritative about what each tool group contains in general.
- Budget `policy: "ask"` pauses for the owner on exhaustion; `policy: "error"` fails the run. `map` workers run with an effective `error` policy and are text-only model calls with no tools; subagent delegates created with `action: "subagent"` store `policy: "error"` by default.
- Delegation is background-only: `agents_spawn` runs another agent in its own hidden child thread with `spawn`/`send`/`retry`/`history`/`stop`; after spawning, end the turn — the child thread's result is posted back as a steering message when it goes quiet and wakes a new run. Never `wait`, sleep or poll for a child.
- The entire `agents` pack/group (`agents_*`, `modes`, `modes_list`, `mode_presets`, `tools_catalog`, `agent_change_*`) is unavailable to subagent delegates (nesting ban); delegates never spawn or manage agents/modes, and cannot ask the user directly.
- Unknown tool names are rejected on `agents_create` (both `action` values) and `agent_change_set` with the nearest matches. Check `tools_catalog` or `references/tools.md` before naming a tool.
