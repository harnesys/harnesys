---
title: "Agent and thread tools"
order: 13
description: "Reference for the agents, modes and threads packs."
---

# Agent and thread tools

The `agents` pack covers the agent catalog, creation, delegation, self-administration, modes and workspace switching; the `threads` pack covers thread inspection, transcripts, wakes and administration. Both use group `agents` / `thread`. Delegates created with `agents_create` action `subagent` cannot use the entire `agents` pack/group (nesting ban). Naming a forbidden tool fails with `tool "<name>" is forbidden for subagents (nesting ban)` and tells the parent to inspect the child with `agents_spawn` action `history` (`threadId`) or the settle report. See [Capabilities](/agents/capabilities/), [Modes](/agents/modes/), [Subagents](/agents/subagents/) and [Threads](/threads/).

## Agent catalog and creation

| Tool | Operations / side effect | Default gate | Policy key |
| --- | --- | --- | --- |
| `tools_catalog` | `agents` / read | ask | `tool:tools_catalog` |
| `agents_list` | none / none | allow | `tool:agents_list` |
| `agents_get` | none / read | allow | `tool:agents_get` |
| `agents_create` | `agents` / none | ask (forced ask when `permissions` set for `agent`) | `tool:agents_create` |
| `agents_spawn` | none / write (`history` read) | ask (`history` allow) | `tool:agents_spawn` |
| `agents_run` | none / `status` read, `send` write, `stop` destructive | allow / ask | `tool:agents_run`, `tool:agents_run:<action>` |
| `agents_handoff` | none / write | ask | `tool:agents_handoff` |
| `agents_manage` | `agents` / write | ask (forced ask when `permissions` set for `update`) | `tool:agents_manage` |
| `agent_change_set` | `agents` / write | derived ask skipped by internal allow gate; explicit `ask`/`deny` honored | `tool:agent_change_set` |
| `agent_change_revert` | `agents` / write | same as `agent_change_set` | `tool:agent_change_revert` |

### `tools_catalog`

The live tool catalog. Input: `scope` (`"deployment"` default or `"agent"`), `agentId` (for agent scope; defaults to caller), filters `query` (substring of name/description; agent rows match name only), `exposure` (`direct`, `deferred`, `none`, `all`), `state` (a ToolState or `all`), `source` (exact, e.g. `host`, `pack:core`, `pack:<name>`, `mcp:<server>`), `group` (exact), `detail` (boolean), `limit` 1–500 (default 100), `offset` ≥ 0. Deployment scope returns `{ tools: [names] }` by default, or rows `{ name, description, sideEffect?, operations?, exposure?, source?, state?, group? }` with `detail: true`, plus `filters`, `count`, `total`, `offset`, `nextOffset?`, `note?`. Agent scope returns that agent's configured default-mode snapshot from the same source as `agents_get`: rows `{ name, exposure, state, source, gate, group? }` with no description, plus `verification { unverifiedTools, deadRefs }`. Core services are always listed with source `pack:core`. Deferred pack tools appear as `granted-deferred`. The loadable set of the current run comes from `load_tools`, not this tool. Unknown names on create/change_set fail with nearest matches.

### `agents_list`

Lists agents available to the caller split into `{ agents, subagents, otherSubagents? }`. Input: optional `scope` (`visible` default = top-level + own subagents, `org` top-level only, `subagents` own only, `all` adds other agents' subagents), `role` / `name` filters, `verbose` (include instructions for every row; a filter isolating one agent also returns instructions), `compact` (only `{ id, name, role, level, parent?, color?, avatarMode?, avatarEmoji? }`), `limit` 1–500 (default 100), `offset` ≥ 0. Rows carry `id`, `name`, `role`, `instructions?`, `tools` (exact allowlist), `skills`, `mcpServers`, `hooks`, `disallowedTools`, `enabledPlugins`, `budget`, `permissions`, `guards`, `model { provider, model, effort? }` (graph default node), `level` (`top` / `delegate` / `plugin`), `parent?`, plus avatar fields. Paginated with `count`, `total`, `offset`, `limit`, `nextOffset?`.

### `agents_create`

Creates an agent. Input requires `action` (`agent` or `subagent`), `name`, `role`, `instructions` (system prompt; the only prompt, registered as `main`), and `tools` (REQUIRED exact names from `tools_catalog`; prefer 2–5; `[]` means no project tools). Shared optional fields: `skills` (skill names), `hooks`, `budget` (`maxSteps`, `maxTokens`, `deadlineMs`, `policy` `ask`|`error`, tuning `warnAtSteps`, `closeOnExhaustion`, `extendDefaultPct`; unknown fields rejected), `graph` (custom graph; omit for default ReAct; validated structurally and rejected with `invalid agent graph`), `color` (palette name), `avatarMode` (`image`|`emoji`|`initials`), `avatarEmoji`, `model` (`{ provider, model, effort?, generation? }`; seeds missing graph nodes), `permissions` (map `tool:<name>` / `tool:<name>:<action>` → `allow|ask|deny`), `guards` (tool guard rules `{ id?, tool, path?, decision: allow|deny, reason? }`, max 100; first match wins per tool/path, `allow` only lifts guard denials). Action-specific: `modeId` only for `subagent` (copies an agent-local mode or org preset into the delegate as default); `mcpServers` only for `agent`.

- `action: "agent"` — standalone top-level agent (sidebar-visible, own threads); `core` is auto-added; omitted budget stores `{ maxSteps: 50, policy: "ask" }`. Setting `permissions` forces a user approval gate even if `tool:agents_create` is allowed.
- `action: "subagent"` — one-shot delegate under the caller, not auto-added to `core`, forbidden from the `agents` pack/group; an explicit budget `policy: "ask"` is rejected (the default delegate budget uses `policy: "error"`); permissions are pre-approved here and intersected with the caller's (ask acts as deny).

The host resolves every tool name to what grants it; a name nothing grants fails with nearest matches. Host/MCP names outside the catalog are accepted and echoed in `unverifiedTools`; core service tools (`load_tools`, `load_skill`, `skills_list`, `Skill`) are auto-granted and are accepted without appearing in `unverifiedTools`. The returned row includes `id`, `name`, `role`, `instructions`, `parentId`, `ownerActorId`, `owner`, `ownerWarning`, `tools`, `unverifiedTools?`, `model`, `budget`, `permissions`, `guards?`. Host runtime only: placed/fleet runs return an actionable error instead of writing.

### `agents_spawn`

Runs another agent in its own child thread. Input requires `action` (`spawn`, `send`, `retry`, `history`, `stop`); other fields depend on action:

- `spawn`: `agentId` (from `agents_list`), `text` (1–8,000 chars), optional `modeId` (agent-local mode or org preset). Returns `{ ok, threadId, runId, agentId, agentName }`. The target must be top-level or the caller's own subagent. The child runs in the background; when it goes quiet its result is posted into the calling thread as a steering message that wakes it. Spawn does not accept per-call budget/workspace/permissions/source config; configure the target agent.
- `send`: `threadId`, `text` — steers a busy child at its next safe point or starts a new run with the full prior conversation when idle. Returns `{ ok, threadId, runId }` or `{ ok, threadId, queued: true }`.
- `retry`: `threadId`, `text` — stops an active run if needed, drops queued messages, replaces the child's last user message and starts fresh from truncated history; returns `{ ok, threadId, runId, replacedThreadSeq }`.
- `stop`: `threadId` — cancels the active run and drops queued messages; returns `{ ok, threadId, runId }`; idle child returns an error.
- `history`: `threadId`, `limit` 1–100 (default 20) — returns child transcript (briefs, assistant text/reasoning, tool calls/outputs, results) with `hasMore`.

Only the thread that spawned a child can `send`, `retry`, `stop` or `history` it (`thread "X" is not a child thread of this thread`). Invalid input errors include `text must be a non-empty string`, `text exceeds 8000 characters`, `limit must be an integer between 1 and 100`, `agentId must be a non-empty string`. Contexts without run control return `run context is unavailable` or `action "..." is unavailable in this context`.

### `agents_run`

Controls **in-thread** background subagent runs keyed by `spawnId` (graph `control:spawn`, map workers, legacy in-thread spawn). Children started with `agents_spawn` live in their own threads and never appear on this board; use `agents_spawn` `history`/`send`/`stop` with `threadId` for those. Actions: `status`, `send`, `stop`. `status` (read, spawnId optional, optional `output: true`) returns a board of in-thread background children: `{ counts: { running, done, failed }, allSettled, agents: [{ spawnId, name, status, idleSec?, last?, errorCode?, writes? }] }`, or with `spawnId` one child detail with `tail`, `error`, `blocked`, `budget`, `quota`, `usage`, `effects`, `caps`, `toolUse`, and `output` when settled. Repeated polls of an unchanged running target return `poll_loop_denied`. `send` (write) takes `spawnId`, `text` to steer at the next safe point. `stop` (destructive) takes `spawnId` and stops the child; it cannot be revived.

### `agents_handoff`

Passes the current thread to another agent (`control:handoff`); origin stays. Input: `agentId` (required). Top-level agents only; delegates must run via `agents_spawn`. Refuses a target with no model configured (`has no model configured; handoff would strand the thread`).

### `agents_manage`

Input requires `action` (`update` or `delete`) and `agentId` (exact id, unique 8+ char prefix, or name). `update` patches `name`, `role`, `instructions`, `model` (rewrites graph default node; `generation` is create-only), `status` (`active`|`archived`), `executionProfileId`, `hooks`, `config`, `permissions` (full replacement map; `{}` resets defaults; forces approval ask), `guards` (full replacement tool guard rules list `{ id?, tool, path?, decision: allow|deny, reason? }`, max 100; `[]` clears; first match wins before gates and permissions, `allow` only lifts guard denials). Capability fields (`tools`, `budget`, `skills`, `defaultModeId`, `mcpServers`, `enabledPlugins`, `sharedSourcePaths`, `sourceLevels`, `secretNames`) are rejected with a pointer to `agent_change_set`; `parentId` and `budgetUsdDaily` are owner settings in the project UI. Owner-only config aliases inside `config` are rejected too: `permissions*` points to the `permissions` field, `guards*` to the `guards` field; `capabilities*`/`packs`, `graph*` and `modes*` point to the project UI (graph can be passed at creation via `agents_create`); `tools*`, `budget*` and `exposure*` point to `agent_change_set` (`changes.tools`/`changes.budget`/`changes.exposure`) or the project UI. Pack setting `ownDelegatesOnly` restricts `update` to own delegates. `delete` removes the caller's own delegate that is not running anywhere and returns `{ removed, name }`; top-level agents are managed in the project UI. Host runtime only.

### `agents_get`

Reads one agent as the self-administration model sees it. Input: optional `agentId` (defaults to caller; exact id, 8+ prefix, or name), optional `sections` array from `identity`, `instructions`, `budget`, `permissions`, `guards`, `skills`, `tools`, `modes`, `exposure`, `sources`, `grants`, `verification`. Omitted sections returns the full details object: budget, permissions, guards, skills, tools, modeId/mode, local modes, `sharedSourcePaths` + path-keyed `sourceLevels` (and `sourcesPathUnavailable` when relevant), `exposure { default, direct, deferred }`, `grants [{ name, exposure, gate, source, state, group? }]` (exposure null unless granted), and `verification { unverifiedTools, deadRefs }`. Grants filters: `grantsQuery`, `grantsState`, `grantsExposure` (`direct|deferred|none|all`), `grantsSource` (`core|pack|mcp|host|all`), `grantsGroup`, `grantsSort` (`name|state|source|exposure|gate`, default name), `grantsLimit` 1–500 (default 100), `grantsOffset`. With sections/filters it adds `grantsTotal`, `grantsCount`, `grantsOffset`, `grantsLimit`, `grantsNextOffset?`.

### `agent_change_set`

Requests a capability change as one recorded change-set. Input: `agentId`, `changes` (at least one of `tools`, `exposure`, `budget`, `skills`, `permissions`, `modeId`, `modes`, `mcpServers`, `enabledPlugins`, `sharedSourcePaths`, `sourceLevels`, `secretNames`; fields replace stored values, `null` clears `tools`/`budget`/`modeId`/`modes`; `changes.sharedSourceIds` is rejected in favor of `sharedSourcePaths`), `reason` (1–1000 chars). `exposure` is `{ default?, direct?, deferred? }`; `sourceLevels` is `{ [absolutePath]: "read" | "edit" }`; `modes` is an array of up to 20 mode definitions. The tool description documents field shapes; mode/budget details live in the `agent-creator` skill.

Self changes require `selfAdministrationEnabled` in the agent's settings; another agent requires its owner's approval. A self change that only narrows or exactly undoes the latest self-applied change applies at once; any expansion or cross-agent change becomes one pending owner approval with the full diff. Applied changes take effect from the next run (`effectiveFrom: "next-run"`); a pending approval parks the run (no tool result) and the owner's decision starts a new run with the outcome (`effectiveFrom: "after-approval"` while pending). The tool returns `{ changeId, status, effectiveFrom, note, capabilityDelta, diff, approvalId?, expiresAt? }`. `sharedSourcePaths` must be absolute source roots on the run host; worktree paths fail `SOURCE_PATH_IS_WORKTREE`, unknown/unreadable paths `SOURCE_PATH_NOT_FOUND`.

### `agent_change_revert`

Input: `changeId`. Reverts an applied update change to your own agent, restoring the exact before state recorded in the change; cannot revert delete changes and changes to another agent can only be reverted by the owner. Refuses with `AGENT_CHANGE_CONFLICT` when the agent changed since. Returns `{ restored: true, effectiveFrom: "next-run", note, diff }`.

## Modes and workspace

| Tool | Side effect | Default gate | Policy |
| --- | --- | --- | --- |
| `modes_list` | read | allow | `tool:modes_list` |
| `modes` | write | ask | `tool:modes`, `tool:modes:<action>` |
| `mode_presets` | write | ask | `tool:mode_presets`, `tool:mode_presets:<action>` |
| `workspace_switch` | write | ask | `tool:workspace_switch` |

### `modes_list`

Input: optional `agentId` (defaults to caller; accepts id/8+ prefix/name). Returns `{ presets, modes, modeId, agentId, active? }`: org mode presets and the target agent's local modes showing instructions, skills and exact tools allowlist; `modeId` is the stored default; `active: { modeId, source }` names the mode the current run gets and the layer binding it (`thread`, `agent-default` or `none`). `active` is omitted when the host cannot read the thread binding or confirm a bound id. `modes_list` is exempt from mode tool allowlists and agent allowlists as a mode discovery tool.

### `modes`

Input requires `action` (`create`, `update`, `delete`, `switch`). `create` requires `id` (lowercase letters/digits/dash/underscore, max 48, `default` reserved), `name` (1–80), `reason` (1–1000) plus optional mode fields; `update` takes `id` and patches only passed fields; `delete` takes `id`; `switch` takes `modeId` and `reason`. Mode fields: `description` (≤200), `instructions` (≤6000), `skills` (≤32), `tools` (exact tool names, strict subset of agent tools; `null` keeps every agent tool, `[]` removes all project tools), `permissions` (tool/action policy map; `null` clears), `exposure` (per-tool direct/deferred; `null` clears), `exposureDefault` (`direct`|`deferred`; `null` clears). On `update`, omitted fields keep current values; `null` clears maps. `switch` must target one of the calling agent's local modes and always becomes a pending owner approval: the run parks and the decision starts a new run in the new mode. Create/update/delete: a self narrowing applies to stored config at once (next run); another agent or an expansion becomes a pending owner approval. Returns the change-set result `{ changeId, status, effectiveFrom, note, diff, capabilityDelta }` (or parks).

### `mode_presets`

Input requires `action` (`create`, `update`, `delete`); `id` and `name` required on create (`exposureDefault` is agent-local only). Mode preset fields are `description`, `instructions`, `skills`, `tools`, `permissions`, `exposure` (no `exposureDefault`); optional `installedByDefault` boolean. `update` patches only passed fields; `exposure` replaces overrides; `tools: null` keeps all agent tools, `tools: []` removes all project tools. Writes immediately and is recorded in the org audit; installing a preset into an agent is a separate agent change, and agents keep their installed copy when a preset changes. Returns the created/updated preset or `{ removed: true }`.

### `workspace_switch`

Input: `path` (absolute path on the run host: exact source root, path inside a source/worktree including a relative subpath, plain folder, or this thread directory to reset) and `reason`. A plain folder is only a location; reads/edits there still need file access rules. On an issue thread the issue owns the location: the path must resolve to a connected source or worktree, and switching is refused while the issue has an attached worktree. Always a pending owner approval: the run parks unchanged and the decision starts a new run in the new location. Returns the change-set result or parks.

## Threads

| Tool | Operations / side effect | Default gate | Policy |
| --- | --- | --- | --- |
| `threads` | `read` / read | allow | `tool:threads`, `tool:threads:<action>` |
| `threads_history` | `read` / read | allow | `tool:threads_history` |
| `threads_search` | `read` / read | allow | `tool:threads_search` |
| `threads_wake` | `write` / write | ask | `tool:threads_wake` |
| `threads_manage` | `write` / `create`/`update` write, `delete` destructive | ask | `tool:threads_manage`, `tool:threads_manage:delete` |
| `threads_member` | `write` / write | ask | `tool:threads_member`, `tool:threads_member:<action>` |

### `threads`

Inspect threads by `action`:

- `list` — active (non-archived) threads in the org: `{ id, title, kind, agentId, agentName, members, current }` (or compact `{ id, title, kind, agentId, agentName, current, memberCount }`). `compact` boolean, `limit` 1–200 (default 50), `offset` ≥ 0. Returns `{ threads, count, total, offset, limit, nextOffset?, currentThreadId, currentThreadInPage?, hint }`; `hint` points at `tail` for run journals and `threads_history`/`threads_search` for transcripts. Action-specific fields are enforced (`threads action "list" does not accept ...`).
- `tail` — last run-journal events of this thread or another (`threadId` optional, default this chat; `limit` 1–100, default 20) — the way to recall tool activity and see runs, failures and comments.
- `inbox` — undelivered inbox items FIFO (`threadId` optional; `limit` 1–100, default 20); requires the thread queue port (`threads action "inbox" is unavailable: thread queue is not wired on this host`).

### `threads_history`

Reads older conversational messages of this thread or another (optional `threadId`), paged with `beforeSeq` (number; default end) and `limit` (at most 50). Returns only people messages and final answers of completed runs; intermediate assistant text and tool outputs are journal-only (`threads` action `tail`); an active run has no final answer yet. Nothing older exists if the channel note says the whole conversation is in context.

### `threads_search`

Full-text search over transcripts. Input: `query` (required), optional `scope` (`thread` default or `org`), `threadId` (narrows an org search or targets another thread), `limit` 1–50. All query terms must match; the last term is a prefix. Matches only people messages and final answers of completed runs (tool outputs and the current run are not searchable); returns newest-first snippets with `threadId` and `threadSeq` to pass to `threads_history`. Hidden workflow threads are excluded from search, and targeting one by `threadId` returns `thread not found`; subagent threads are searchable (including in org search before the limit is applied) when their parent chain reaches a visible thread, and otherwise stay hidden. Uses the same `run_events` full-text index as the thread header search.

### `threads_wake`

Input: `threadId` (must be visible in `threads` action `list`), `text` (1–8,000 chars), optional `dedupKey` (1–128 chars; idempotent per thread forever — include a date in keys for recurring wakes). Enqueues a message into the thread inbox without interrupting an in-progress tool call or model step: idle starts a run; busy queues; parked in a wait delivers after wait resolves; group threads are rejected. Returns `{ status: "delivered" (runId), "queued" (reason active_run|pending_ask) | "coalesced" }`. Unavailable without wake wiring: `threads_wake is unavailable: thread wake is not wired on this host`.

### `threads_manage`

Administrative actions; field whitelists are enforced per action (`threads_manage action "<action>" does not accept ...; valid fields for ...`).

- `create` — creates a thread you own: `kind` (`chat` holds exactly one agent — you; `group` needs two or more `agentIds`), optional `title`, `agentIds`, `issueId`, `icon`, `color`.
- `update` — patches `title`, `icon`/`color` (`null` clears), `policy` (`responderMode`, `mentionGating`, history/context settings, `contextFiles`, `autoReplyAgentId`) or `issueId` (uuid binds, `null` unbinds) of a thread you are a member of; `threadId` required; omitted fields unchanged.
- `delete` — permanently deletes a thread you own with its run history, attachments and plan; returns `{ threadId, deleted: true }`.

### `threads_member`

Input: `action` (`add` or `remove`), `threadId` (default this chat), `agentId` (required). Only group threads you are a member of: people membership stays owner-managed; personal chat/issue threads hold exactly one agent (use `automation_create` with `targetKind: "new"` instead); the last agent cannot be removed. `add` returns `{ thread, added: agentId }`; `remove` returns `{ thread, removed: agentId }`; missing wiring errors (`thread membership is not wired on this host`).
