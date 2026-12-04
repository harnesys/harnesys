# Capability Packs — canonical inventory

The pack set and every tool below are taken from the pack definitions in `packages/harnesys/src/packs/*` (each `definePack` carries `meta.tools` and a `specSchema`) and from the host pack list in `apps/server/src/app/domain/runtime/org-pack-list.ts`. There are **23 host packs**; the host additionally injects `load_skill` and `load_tools`, which belong to no pack.

A run sees the tools granted by its enabled `packs` plus its host and MCP sources, narrowed by the agent's `tools` allowlist when set. This file describes what each pack contains in general; the agent's own Tools section is authoritative for that agent.

## Agent tool allowlist

`tools` is the agent's exact allowlist. `agents_create` and `agents_create_subagent` require it: call `packs_tools` first, list only the tools the role needs (2-5 is a good target), and omit `packs` to let the host infer packs from those names. A top-level create also enables `core`; a subagent does not. Passing `packs` is optional and uses exactly that map: every pack-provided name in `tools` must belong to an enabled pack, and `disabledTools` wins. Host/MCP/core names that no pack owns are accepted and echoed in `unverifiedTools`.

- `tools: []` is a valid empty allowlist: no non-core pack or host tools. Core pack tools and core services (`load_tools`, `load_skill`, `Skill`) stay when `core` is on, except interactive tools the sandbox removes; host run-context tools such as `threads_history` are exempt on main-thread runs.
- `disabledTools`, `disallowedTools`, mode lists, permission denies, and the sandbox are applied before the allowlist. An allowlisted tool still cannot beat them.
- Once `tools` is set, a later pack upgrade cannot add a tool to that agent. Add the name explicitly.
- `agents_update` replaces `tools` only when the host runs it with `ownDelegatesOnly`, and then only on your own delegates: every name must already come from the target's enabled packs or be a core service, so the replacement narrows and never widens the source set. The allowlist cannot be unset; `[]` is an explicit empty allowlist, not a return to full pack access.

## Value shapes (the `packs` map)

| Value | Meaning |
|---|---|
| `true` or `{}` | Pack enabled with defaults. |
| `{ "spec": { ... } }` | Pack enabled with per-pack settings (fields below). |
| `false`, `null` | Pack explicitly off; an intentional owner decision (`owner-disabled`). |
| key absent in a stored map | Pack never granted (`not-granted`); not the same as owner-disabled. |
| `{ "disabledTools": ["tool_name"] }` | Pack enabled with those tools removed; the trimmed tools are `owner-disabled`. Unknown names are a fatal capability warning. |
| `{ "exposure": { "tool_name": "deferred" } }` | Overrides exposure per tool (`direct` or `deferred`). Unknown names are a fatal warning. |

- `disabledTools` and `exposure` only apply to packs that are on; entries for an inactive source raise a fatal capability warning.
- Stored config keeps the owner's decision: explicit `false`/`null` survive in `packDeclarations`, while `packsFromConfig` returns only enabled packs (`apps/server/src/app/domain/agent/agent-pack-config.ts`). A key that was never present is `not-granted`; do not call it owner-disabled.
- An absent map or an empty map with no `toolsJson` is legacy and keeps the default `{ core, files, shell }`. An empty map with `toolsJson` present is explicit none. A map whose entries are all `false`/`null` stays empty and keeps those declarations.
- Tool-name aliases are accepted in `tools`, `disabledTools` and mode lists: `Read`→`read_file`, `Write`→`write_file`, `Edit`→`edit_file`, `Glob`→`glob`, `Grep`→`grep`, `LS`→`list_dir`, `Bash`→`shell`, `WebFetch`→`fetch` (`packages/harnesys/src/application/tool-aliases.ts`). Claude-Code-only names (`TodoWrite`, `WebSearch`, `Task`, …) have no analog and are ignored.
- Unknown pack names are accepted at save time, then produce no tools and a `[capabilities] pack "x" is not registered by the host` warning at run start.
- `packs.agents` is rejected for subagents (`packs.agents is forbidden for subagents (nesting ban)`); their `tools` cannot name agents-pack tools either.
- Add-on packs are registered dynamically as `<addonId>.<packName>` and their tools are exposed as `<packName>_<toolName>`; they are not part of the 23 host packs.

## Capability states

Every absent tool, skill or pack has one cause.

| State | Meaning | Action |
|---|---|---|
| `owner-disabled` | Explicit `false`/`null` or a `disabledTools`/mode/allowlist trim. Intentional owner decision. | Ask the owner to enable it. Do not report a bug. |
| `not-granted` | The agent was never granted the pack or tool (key absent). | Ask the owner to grant it; it is not disabled. |
| `runtime-unavailable` | Granted, but the host/fleet does not provide the pack, or the sandbox removed an interactive/agents-pack tool. | Host/fleet limitation: move the agent or remove the pack. Sandbox-hidden tools are the parent's to do. |
| `permission-denied` | The permission policy denies the operation for this run. | Do not retry or work around; the owner or user changes the policy. |
| `deferred` | Reachable, schema not loaded. | Call `load_tools` with the exact name first. |

`packs_tools` reports each source's `availability` (`enabled`/`owner-disabled`/`not-granted`/`runtime-unavailable`), `reason`, `disabledTools`, `deferred` and `allowed`. The `capabilities` note and `load_tools` (`unavailable`) report individual withheld tools with the cause above; names `load_tools` does not recognize are typos and return nearest matches. Do not report these states as bugs, retry the identical call, or substitute another tool.

## Exposure: direct, deferred, `load_tools`

- Every tool defaults to `direct`: it appears in the agent's Tools section immediately.
- `deferred` tools are hidden from the Tools section; a tail note lists every deferred name (full descriptions while they fit) and `load_tools(["name"])` loads the schemas for the rest of the run. Call `load_tools` with no names to list every deferred tool; unknown names return the nearest matches.
- MCP server tools are created deferred by default (`packages/harnesys/src/application/mcp/create-mcp-tool.ts`), so an agent using MCP must call `load_tools` first. When the agent has a `tools` allowlist, its MCP tool names must be listed there too.
- A mode preset's `packs` list marks every pack not in that list as deferred (mode "preload"), and `mode.exposure` can override single tools.
- `load_tools` is injected by the host only when the run has deferred tools; `load_skill` is injected for skill access. Neither appears in the pack tables below.

## Inventory

### core — host-mandated loop tools
No settings. No permission gate. Always required for a functioning agent.

| Tool | Does |
|---|---|
| `ask_user` | Ask the human a question and park the run until the reply. |
| `map` | Queue a fan-out over a JSON array (max 32) for the graph `control:map` node; per-item template with `$item`/`$index`. A worker is a text-only model call: it sees only its item text plus the shared `instruction` — no thread history, no fan-out goal, no tools (a tool call fails that item). Items must be self-contained tasks; shared goal/context belongs in `instruction`. |
| `wait` | Park the run on a timer (1 ms–7 d) or a signal (`signal: 'issue:<id>'`); optional `timeoutMs` bounds a signal wait (default 30 min). Never for a spawned child — its settle report is a steering message, and a parked run holds it until the wait resolves. Top-level runs only — sandboxed delegates have no `wait`. A run cannot await its own issue execution — the tool refuses and asks to finish the turn. |
| `my_inbox` | Read the acting agent's personal notifications (`action: 'list'` marks the returned rows delivered) and acknowledge handled ids from a previous list (`action: 'acknowledge'` marks them read). Org notices are shared and never acknowledged here. |

`core` also adds the `core-tools` tail note explaining when to use `map`, `wait`, `ask_user`, `my_inbox`.

### files — project files
Settings: `root` (string), `blocklist` (string[]). Gates: `fs.read` for reads, `fs.write` for writes.

| Tool | Does |
|---|---|
| `read_file` | Read a text file with numbered lines; offset/limit, 2000-line cap, `truncated` flag. |
| `file_read_image` | Read png/jpeg/webp and show it to the model next turn; oversized files are downscaled. |
| `extract_file_text` | Extract text from PDF (text layer), DOCX, XLSX/XLS (sheets as Markdown) and CSV. |
| `write_file` | Write or create a text file, or a `files` batch; replaces an existing file unless `overwrite: false` (per entry or call-wide). |
| `write_xlsx` | Create a multi-sheet Excel workbook with bold headers and column widths. |
| `write_docx` | Create a Word document from blocks: headings, paragraphs, bullets, tables, page breaks. |
| `edit_file` | Exact string replace; unified diff for a single edit, counts for an `edits` batch. |
| `delete_file` | Delete a file by path, a `paths` batch, or files by glob pattern (`pattern` defaults to dry-run, `dry_run: false` executes; directories need `recursive: true`). |
| `move_file` | Move or rename a file or a `moves` batch; creates the target parent directory, refuses an existing target unless `overwrite: true`. |
| `list_dir` | List directory entries under the workdir. |
| `glob` | Find files by glob pattern (`path` scans another directory, e.g. an attached source root; results stay workdir-relative). |
| `grep` | Search file contents with a regular expression. |
| `attach_file` | Attach a file to the agent reply for the user: `mode: 'copy'` (default) snapshots bytes as a thread attachment (generated deliverables), `mode: 'link'` references an existing thread-dir or connected-source file in place and follows it (moved/deleted file means the link no longer opens — copy to keep). Read-gated; `name` overrides the display name. |

Batches (`write_file` `files`, `edit_file` `edits`, `delete_file` `paths`, `move_file` `moves`): business errors (missing source, blocked path, `old_string` miss, target collision) land in `failed[]` while valid entries still apply; an access-policy denial on any path aborts the whole call before anything executes. Overwrite defaults differ on purpose: `write_file` replaces unless `overwrite: false`, `move_file` refuses unless `overwrite: true`.

### shell — thread shell, terminals, SSH
Settings: `timeout` (1–600000 ms), `allowlist`, `blocklist` (string[]). Gate: `process` on every tool.

| Tool | Does |
|---|---|
| `shell` | Run a shell command; optional background, terminal or remote target. |
| `terminal_spawn` | Start a named terminal session (host, ssh or REPL) kept across calls and shared in the sidebar. |
| `terminal_write` | Write to a session stdin; `0x03` = Ctrl+C, `0x04` = EOF. |
| `terminal_read` | Read session output (non-destructive); until-regex matches the raw PTY stream since `since`, incl. echoed input and ANSI — anchor patterns to output-only text (max 30 s). |
| `terminal_kill` | Kill a session or background job, including a user-opened shell. |
| `terminal_list` | List sessions and background jobs, including user-opened ones. |
| `hosts_list` | Registered SSH hosts: exact connection name, address, user, last-known state, fleet-node flag. |
| `port_forward` | Open an SSH port forward as a background job. |
| `remote_copy` | Copy files over SSH through a tar pipe (push/pull). |

A remote target names a registered Harnesys host by its exact connection name: `shell` and `terminal_spawn` take `target: { kind: "ssh", host: "<name>" }`, `port_forward` the same target, and `remote_copy` a `host` field. `hosts_list` returns those names with their last-known state and fleet-node flag; an empty result means the owner has registered none. A match reuses the saved host, port, username, Vault credentials and shared ControlMaster; a name that matches nothing is an ad-hoc ssh destination. An `ssh-host` permission rule matches the registered connection name, and the raw hostname otherwise. On an SSH target only the command runs remotely — file tools (`read_file`, `grep`, `glob`, `write_file`, ...) keep operating on the run host, and an SSH source stays files-plus-terminal until its host is made a fleet node.

`shell` has no path gate: file-access rules apply to the file tools, not to commands. Core conduct still forbids using shell to reach a path those tools would refuse (see `file-access` denial text and the `harnesys-system` runtime reference).

### image — image generation
Settings: `provider`, `model`. No permission gate.

| Tool | Does |
|---|---|
| `image_generate` | Generate an image from a detailed English prompt; returns the image's absolute path and attaches the image to the chat. |

### decision — decision-model probabilities
Settings: `provider`, `model` (override the org decision model). No permission gate.

| Tool | Does |
|---|---|
| `decide` | Estimate calibrated probabilities for questions about one shared state: `boolean` → P(true); `choice` → winning key plus the full probability map; `score` → expected level index plus the distribution; `box` → normalized top/bottom/left/right fractions from exactly one image (box support depends on the decision model). Up to 16 questions per call; a model that declines fails the whole call instead of returning a verdict. |

### web — search, HTTP, browser
Settings: `provider` (`duckduckgo` \| `searxng`), `searxngUrl`, `maxResults` (1–20), `engine`, `allowPrivateNetwork`, `stealth`, `headed`, `browserLoginRefs`. `provider`, `searxngUrl` and `maxResults` are optional overrides of the organization search settings (Settings → Browser); omitted means follow the organization default. `browserLoginRefs` limits which website credentials the pack may use. Gate: `network`.
Pack skill: `browser` (bypasses the agent's `skills` allowlist).

| Tool | Does |
|---|---|
| `web_search` | Web search for current information. Every entry echoes the `provider` that served it (`duckduckgo`\|`searxng`). Single `query` or batched `queries` (up to 5, answers in request order); searxng adds `language`, `time_range`, `categories`, `pageno`, `engines` and returns `engines_used` / `unresponsive_engines` / `infoboxes`; relative/proxy links are resolved against the searxng base and unusable ones dropped with `dropped_unusable_links`. |
| `fetch` | HTTP request (GET/POST/PUT/PATCH/DELETE/HEAD) for http/https URLs. |
| `browser_login` | Log the browser session into a website with an org-approved credential; the password stays in the vault and never enters input, output or logs. `browser_login_not_allowed` and `browser_login_failed` are user-actionable, not retryable. |
| `browser_credentials` | List website logins granted to this agent (`credentialId`, name, login URL, status); use the id with `browser_login`. An empty list means the owner has not granted any website login. |
| `browser_fetch` | One-shot page scrape to Markdown without a browser session; only on one-shot engines (obscura, lightpanda) — not registered on system browsers (chrome/chromium), use `browser` there. Returns `bytes` and an `empty body` note when a page is unreadable. |
| `browser` | Full agent-browser CLI surface in a thread session; load the `browser` skill for commands. |
| `browser_close` | Close the browser session and stop the engine. |

### lsp — language server
No settings. Gate: `fs.read`.

| Tool | Does |
|---|---|
| `lsp_diagnostics` | Diagnostics for a file. |
| `lsp_definition` | Go to definition. |
| `lsp_references` | Find references. |
| `lsp_hover` | Hover / type info. |

The language server is rooted at the run root: files outside it are rejected — for a file in another project or a shared source, run its own checker from its directory instead, e.g. shell `cd <that dir> && npx tsc --noEmit`.

### agents — fleet management
Settings: `ownDelegatesOnly` (boolean, narrows `agents_update` from its default whole-org scope to the caller's own delegates; delete is always own-delegates only). Gate: `agents` on create, spawn, handoff, update, delete; a permissions change on create/update asks the user even when `agents` is allowed.
Forbidden on subagents.

| Tool | Does |
|---|---|
| `packs_tools` | Per-source tool inventory (pack/host/mcp): `availability` (`enabled`/`owner-disabled`/`not-granted`/`runtime-unavailable`), `reason`, tool names, `disabledTools`, `deferred`, and `allowed` (the intersection with the agent's tool allowlist). Default is compact; full descriptions via the `pack` filter or `detail: true`. |
| `agents_list` | List agents with id, name, role, `tools`, `packs`, `packsDisabled` (owner false/null only), skills, budget, permissions, model (`{ provider, model, effort? }`, derived from the graph default node), level, parent. Rows omit instructions by default; the full instructions arrive when the filter isolates one agent or with `verbose: true`. |
| `agents_create` | Create a standalone top-level agent. `tools` is required (exact names; call `packs_tools` first, prefer 2-5); `packs` is optional and inferred from `tools` when omitted, with `core` auto-enabled. Omitted graph → default ReAct graph, omitted budget → `{ maxSteps: 50, policy: "ask" }`. `model` seeds missing graph nodes; when omitted, the project default model does. Echoes the derived default-node `model` and `packsConfig`. |
| `agents_create_subagent` | Create a one-shot delegate under the caller (no user, no `agents` pack and no agents-pack tools). `tools` is required; `core` is not auto-added. |
| `agents_spawn` | Queue one-shot subcontracts for the graph `control:spawn` node; children always run in background and their settle reports enter the thread as steering messages that wake a new run — never wait or poll for one; per-call `budget`, `permissions`, optional `workspace`, `sourceIds`, `sourceLevels`. A delegate inherits the parent's effective shared sources and levels; overrides only narrow them, and `workspace` sets the child run root. A child that hits an `ask` gate settles with `delegated_ask` naming the tool and operation. |
| `agents_status` | Board of background subagents in this thread; no `spawnId` returns the cheap board, with `spawnId` one child detail (tail, `error`, `blocked`, effects, `toolUse`), and `output: true` is the only full-output collection path. |
| `agents_send` | Steer a running background subagent; the text is applied at its next safe point. |
| `agents_stop` | Stop a running background subagent; it cannot be revived. |
| `agents_handoff` | Transfer this thread to another top-level agent (`control:handoff`). |
| `agents_update` | Whole-org by default, narrowed to own delegates with the `ownDelegatesOnly` spec. Patch name/role/instructions, model `{ provider, model, effort? }` (rewrites the graph default node), budget (limits, policy, plus tuning `warnAtSteps`/`closeOnExhaustion`/`extendDefaultPct`), budgetUsdDaily, status, parentId, executionProfileId, defaultModeId, skills, mcpServers, sharedSourceIds, sourceLevels, secretNames, enabledPlugins, hooks, config, permissions, tools. `tools` replaces the allowlist only on your own delegates, only with names the target's enabled packs already provide or core services, and cannot be unset. Setting `permissions` always parks an approval ask (also under `agents: allow`); `permissionsJson`/`permissions` inside `config` fails with an error; graph and packs stay owner-only. |
| `agents_delete` | Remove your own delegate that is not running anywhere (always own-delegates-only). |

`agents_create` and `agents_create_subagent` accept `hooks` (lifecycle handlers, same schema as `agents_update`); `agents_list` returns them when present.

### automations — trigger management and event subscriptions
No settings. No permission gate. Manages trigger instances of every installed add-on without per-add-on tools, and subscribes directly to the host event bus. Trigger kinds are read from installed manifests; config is validated against the kind's `configFields` (required, type, select options, pattern, `visibleWhen`, groups). Kind-specific operations are declared as actions and invoked with `automation_action`.

| Tool | Does |
|---|---|
| `automation_kind_list` | List installed trigger kinds with `configFields`, `connection`, `limits` and `actions`; optional `addonId` filter. |
| `automation_list` | List instances with addonId, kind, label, enabled, config and target. |
| `automation_get` | Read one instance including the full target and pre/post scripts. |
| `automation_create` | Create an instance for any kind; threadId/agentId default to the caller; config must satisfy the kind's fields. Omit `addonId`/`kind` to create a platform event subscription instead: `config { events: "comma-separated glob patterns over the catalog, e.g. platform:issues:*, harnesys.scheduler:schedules:missed", filters? }`, target = thread or notify (`channel` + `recipient`, mutually exclusive with `threadId`/`agentId`; `inbox`/`telegram`/`email`/`webhook`, scripts rejected). The inbox recipient is `{}` (org notice), `{actorId}`, `{departmentId, targetKind: "department-lead"\|"department-members"}`, or `{targetKind: "org-role", role: "owner"\|"admin"}`; targets resolve at save and at fire, and an unresolved target fails with the fix named. A pattern matching no catalog event is refused (422, nearest names). |
| `automation_update` | Patch label/config/instructions/enabled or target fields; target fields merge into the stored target, so `scripts` alone updates only scripts. The target agent must already be a member of the target thread (personal threads hold one agent). |
| `automation_action` | Invoke a kind-declared action (`status`, `test`, `deliveries`, `rotate_secret`, ...) with input validated against the action `inputSchema`. |
| `automation_set_enabled` | Pause or resume an instance. |
| `automation_delete` | Delete an instance permanently; requires `confirm=true`. |
| `automation_events` | The event catalog for subscriptions: every entry `{name, source}` where `source` is `"platform"` or `{addonId, available}` (add-on entries add their declared `title`/`description`); `available: false` marks a disabled add-on's events. Names are `namespace:domain:event`, matched by glob. |
| `automation_fires` | The per-fire journal (7 days), newest first: `{instanceId, runKey, outcome, reason, runId, firedAt}`; outcomes `fired`/`queued`/`notified`/`script-only`/`failed`/`suppressed` (reason says why). `instanceId` filter, `limit` default 20. |
| `automation_script_runs` | Recent pre/post script runs with status, exit code, gate verdict and output tails. |
| `automation_script_test` | Run a pre script and gate in the workspace without firing. |

The system skill `automations` (`apps/server/assets/skills/automations`) documents config field types, the gate matrix and the action table with three references; list it in the agent's `skills` to make `load_skill("automations")` work.

### mcp — MCP server management
No settings. Gate: `mcp_manage`.

| Tool | Does |
|---|---|
| `mcp_list` | List MCP servers with config, cached connection status (`connectedAt` handshake time; not re-probed) and `lastCheck` `{at, connected, error?}` of the last probe. |
| `mcp_connect` | Register or replace a server, probe it, return its tools. |
| `mcp_check` | Health-check a server with a fresh probe; the source of truth when `mcp_list` status may be stale. |
| `mcp_toggle` | Enable or disable a server. |
| `mcp_remove` | Remove a server entry. |

### plan — this thread's execution plan
No settings. No permission gate. Adds the `active-plan` tail note while a plan has pending work. Plan-level status is derived from item states (draft / in_progress / completed).

| Tool | Does |
|---|---|
| `plan_save` | Create or overwrite the thread plan (overview + ordered items). |
| `plan_item_update` | Update item statuses (`pending`, `in_progress`, `completed`, `failed`, `cancelled`) by id, unique prefix or order, with an optional `resultNote` — one `itemId`/`status` pair or an `items` batch applied in a single plan write. |
| `plan_delete` | Delete the thread plan and clear it from the inspector. |
| `plan_get` | Read the current plan and item statuses. |

### threads — thread discovery, transcripts and wakes
No settings. Gate: `read` on the history/list/read paths; `threads_wake` is a `write` and `threads_inbox` a `read`.

| Tool | Does |
|---|---|
| `threads_list` | List threads in the org; `current=true` is this chat. |
| `threads_history` | Read older messages of this or another thread, paged with `beforeSeq`. |
| `threads_search` | Keyword search over transcripts (`scope=thread` or `scope=org`). |
| `threads_tail` | Last run-journal events of a thread (runId, kind, time, preview). |
| `threads_wake` | Enqueue a message for a thread's agent (`threadId` from `threads_list`, `text` 1..8000, optional `dedupKey` 1..128): idle thread → `{status: 'delivered', runId}` starts a new run; active run or parked `wait` → `{status: 'queued', reason: 'active_run' \| 'pending_ask'}` delivered after the run finishes or the wait resolves; `dedupKey` is permanent — the same key enqueues at most once per thread, ever (`{status: 'coalesced'}` on repeat); put the date in the key for recurring wakes, or later days coalesce. Group threads are rejected. |
| `threads_inbox` | List the thread's undelivered inbox items (FIFO, `limit` 1..100, default 20): `{itemId, text, origin, targetRunId, clientEventId, queuedAt}`; a `targetRunId` item steers that run at its next safe point, the rest deliver as new input when the thread drains. |

The wake goes through the same queue platform trigger fires use: a message never interrupts a tool call or model step in progress. `references/runtime.md` covers the delivery states in full.

### issues — boards, issues, dispatch
No settings. No permission gate. Adds the `issue-workflow` tail note.

Bulk writes take a batch field instead of repeated single calls: `issue_create` `issues`, `issue_move` `moves`, `issue_update` `updates`, `issue_archive` `issueIds`, `issue_comment` `comments`, `issue_dependency` `links`, `issue_nudge` `issueIds`, `issue_attachment_add` `attachments`, `label_create` `labels`, `label_delete` `labelIds`. Entries apply in order; the result reports per-entry `failed` and never blocks the rest. When a dispatched run ends without a handoff (budget exhaustion, failure, cancellation, or silent completion), the host posts a `Host notice: Run <runId> ...` comment on the still-in-progress issue (no auto-move, no auto-retry).

A dispatched executor must end on the board: comment the result and move the card, or comment the blocker and leave it. A follow-up issue is not a handoff by itself; name it in a comment on the current card. A thread-only message is not board-visible, and the host posts a `completed without a hand-off` notice when the run changed nothing.

| Tool | Does |
|---|---|
| `issue_board_list` | List boards with statuses, owning unit (`departmentId`) and automation rules. |
| `source_list` | List sources an issue can bind to (git or folder). |
| `board_create` | Create a board from a template (`dev`, `simple`, `crm`, `blank`). |
| `board_update` | Edit name/description/color/icon. |
| `board_rule_save` | Create or update a rule (trigger → conditions → actions). |
| `board_rule_delete` | Delete a rule; requires `confirm=true`. |
| `board_delete` | Delete a board and all its issues; requires `confirm=true`. |
| `issue_create` | Create an issue in the entry status unless `statusKey` is given; assign `assigneeActorId` (canonical) or the deprecated `assigneeAgentId` agent alias; entry rules fire; open blockers suppress agent firing and the result carries `fireSuppressed`. `compact=true` returns `{ id, title, statusKey, fireSuppressed? }` (batch items shrink too). |
| `issue_move` | Move to any status; optional `assigneeActorId` (or deprecated `assigneeAgentId`) override and comment; open blockers suppress agent firing and the result carries `fireSuppressed`. `preview=true` (single issue only) runs the rule/guard/worktree/dispatch preflight and writes nothing. |
| `issue_update` | Edit fields, labels, assignee (`assigneeActorId`; `unassign` clears; `assigneeAgentId` is a deprecated alias), due date (`clear`), or board. |
| `issue_assign` | Assign an actor, unit lead or the assignee unit lead; returns the resolved assignee and dispatch state; `stopActiveRun` must be explicit. |
| `issue_escalate` | Preview the applicable escalation policy, anchor, next step, resolved targets and an `advance` option when the first pending step has no target; fires only with `confirm=true` (`fire=true` without it is refused); `advance=true` with confirm skips unresolved earlier steps, records them as `manual-skip` and fires the next resolvable step, but never skips a claimed/in-flight step; a scheduler-claimed step returns a retryable `ESCALATION_STEP_IN_FLIGHT` conflict (`retry`/`reassign`); a no-pending-step result names the reason and offers reassignment. |
| `issue_archive` | Archive issues to hide them from the board (`archived=false` restores); batch via `issueIds`. Archived issues stay readable with `issue_get` or `issue_list includeArchived=true`. |
| `issue_nudge` | Re-fire the assignee on a started-status issue and return `{ issue, outcome, retryAt, message }`; `thread-busy` and `waiting` are deferred automatically, `failed` names the guard/worktree/handoff/launch cause. A guard-blocked card returns `failed`; use `issue_redispatch` only to force a retryable block. |
| `issue_redispatch` | Force a fresh dispatch attempt on a started-status issue (clears `blockedReason`/`retryAt`); optional `agentId` override; fails while an execution is active. |
| `issue_get` | Full issue view: comments, subtasks, dependencies, attachments, board rules; `assignee` is `{id, kind, displayName}` and `dispatch` is explicit. |
| `issue_list` | Filter by board/status/`assigneeActorId`/`assigneeKind`/label/priority/type; `assigneeAgentId` is a deprecated alias; archived issues are hidden unless `includeArchived=true`. |
| `issue_comment` | Add a comment as this agent. |
| `issue_dependency` | Add or remove a `blocks`/`relates`/`duplicate` dependency. |
| `issue_attachment_add` | Attach a source file reference (`sourceId` + path). |
| `label_list` | List dispatch labels. |
| `label_create` | Create a dispatch label. |
| `label_delete` | Delete a label; requires `confirm=true`. |

A run fires only when the entered status category is `started`. In the `dev` template (the starter board) `todo` is `started`, so a rule on Todo starts an agent on entry. `simple` and `blank` use different keys; read the board with `issue_board_list` before wiring rules.

### directory — organization structure and people
Opt-in, read-only. No settings. No permission gate beyond the pack grant; owner/UI writes stay in the structure use cases and require `member.manage`. The separate opt-in `org-admin` pack below is the trusted agent path for those writes. It is not on by default: add `directory: true` to the agent's `packs` map; an existing agent without that entry does not gain these tools. Adds a `team` tail note at run start.

| Tool | Does |
|---|---|
| `org_directory` | Read people, agents and units. `query` matches actor display name, handle or unit name; `kind` filters people/agents; `departmentId` limits actors and units to that unit subtree; `includeDelegates` adds helper agents created by other agents (hidden by default). Returns at most 100 actors and 200 units and sets `truncated`; narrow with `query` or `departmentId`. Actor rows carry `id`, `agentId` (`null` for people), `units` (`id`, `name`, `role`, `isPrimary`), `status`, `owner` (agents only), `ownerActorId` and `openAssignments` — the live count of open issues assigned to that actor (people and agents), `0` when none, `null` only when assignment counting is unavailable. Unit rows carry `lead` and `memberCount`. |
| `org_unit_get` | Read one unit by `departmentId`: unit fields, `lead`, `members` with role and primary flag, and `parentChain` (immediate parent first, up to the root). Delegates are excluded from members; a missing, departed or inactive lead returns an actionable `warning`. No escalation summary in this tool yet. |
| `org_chart` | Read the unit tree: roots without `departmentId`, or that unit's subtree with `departmentId`. Nodes are sorted by name and carry the lead (`agentId` for agents), `memberCount`, `agentCount` (delegates excluded unless `includeDelegates`) and `agentsWithoutOwner`; capped at 200 units and depth 20, with `truncated` when units are omitted. |

All three tools are read-only and return `{ error }` rather than throwing into the run. An unknown unit names the id and tells the caller to run `org_directory` and retry with a valid `departmentId`.

Actor rows carry two ids. `id` is the actor id used by issue assignment, escalation targets and notifications. `agentId` is the agent registry id used by `agents_spawn`, `agents_update` and `org_agent_owner_set`. Use the matching id for the job; the agent's `agentId` is not an assignment target.

The team card is one compact `<team>` note at run start: `You are <name>, an agent in unit <unit> (lead: ...)`, up to 12 teammates, and the immediate parent unit. Delegates are excluded. With no unit, the note says `independent agent` and names the owner, says `no owner configured`, or reports that the owner departed; a missing actor produces an explicit unavailable note instead of an empty block. When `my_inbox` is granted (the `core` pack is on and the tool is not disabled), the note ends with `Open inbox: N (X assignments, Y mentions).`; otherwise it has no inbox line. Fleet/worker runs receive the same tools and note through `WorkExecutorDeps`; directory data is read locally, with no relay call.

### org-admin — root-level organization configuration

Opt-in and root-level. No settings. No permission gate beyond the pack grant. Grant it only to the one master/configuration agent the owner designates; it is not a worker pack. Host/main runtime only: the fleet path does not register this pack, so a fleet-placed run with `org-admin` granted gets zero `org_*` tools and the fatal `pack "org-admin" is not registered by the host`; remove the pack or move the agent to the host. Writes run through the structure, membership, agent-registry, board and escalation paths; reads still need `directory`/`issues` for actor, agent and board ids.

| Tool | Does |
|---|---|
| `org_unit_create` | Create a unit with optional parent and lead; duplicate names, cycles and depth beyond 20 are refused. |
| `org_unit_update` | Patch name/kind/description/parent/lead; `leadActorId: null` clears the lead and runs deputy repair, a new lead demotes the previous one. |
| `org_unit_delete` | Delete a leaf unit (`confirm=true`); refused with children; removes memberships and unit policies and clears board owning units. |
| `org_unit_member_add` | Add an actor with `role` (`lead`/`deputy`/`member`) and `isPrimary`; a new lead demotes the existing one. |
| `org_unit_member_update` | Change role/primary flag; demoting a lead promotes the earliest active deputy or leaves the unit leaderless. |
| `org_unit_member_remove` | Remove one membership; a lead removal runs deputy promotion; other memberships stay. |
| `org_unit_chain` | Read the chain from a unit in `accountable` (person lead/deputy, agents skipped) or `any` mode; returns steps, resolved actor and issues. |
| `org_actor_primary_unit_set` | Set or clear (`null`) an actor's single primary unit, adding a membership when needed. |
| `org_member_list` | List people with `userId`, login, name, capabilities and derived role preset. |
| `org_member_update` | Set a role preset or replace the full `capabilities` set (exactly one); last-owner guard refuses dropping the final `org.delete` holder. |
| `org_member_remove` | Offboard a person (`confirm=true`): revokes sessions, departs the actor, removes units and unassigns open cards; last-owner guard. |
| `org_agent_owner_set` | Set or clear (`null`) an agent's owner; pass the agent row's `agentId`, and an active person actor id as the owner. |
| `org_board_unit_set` | Set or clear (`null`) a board's owning unit; existing rules and issues are unchanged. |
| `org_escalation_policy_list` | List org/unit policies with steps, `enabled` and `effectiveFrom`; reading claims the seed-once marker. |
| `org_escalation_policy_create` | Create one policy per event and scope with 1–10 steps; a second policy for the same event/scope is refused. |
| `org_escalation_policy_update` | Patch name/enabled/steps; scope and event are immutable; a step edit or re-enable resets `effectiveFrom` and never backfills. |
| `org_escalation_policy_delete` | Delete a policy and its steps (`confirm=true`); escalation events are retained with policy/step snapshots; a deleted default is not recreated. |
| `org_escalation_policy_preview` | Resolve every step's targets with `status` (`resolved`/`unresolved`/`subject-required`) and reasons before enabling a policy; optional `issueId` resolves assignee-dependent steps against a real issue. |
| `org_escalation_events` | Read the escalation history for one issue/approval subject, newest first, with state and target. |
| `org_team_bootstrap` | Host-only one-call bootstrap in one transaction: up to 20 units (depth 20), 1–20 agents, one board with 2–20 statuses and up to 50 rules, and up to 10 unit-scoped escalation policies with 1–10 steps. `idempotencyKey` (8–128) replays the stored result, including `teamName`, without duplicate writes; a validation or write failure rolls back. |

`org_team_bootstrap` units are created parent-first and referenced as `{ kind: "new", key }` or `{ kind: "existing", departmentId }`; board-rule `assign_role`/`assign_agent` actions take a `roleKey` that references an agent key from the same call; policies are unit-scoped only, so org policies are refused. Policy `set_status` actions must use a status key from the bootstrap board. Unknown status, unit, agent or policy keys, parents, owners or sources are refused before any write. Agent graph nodes are seeded from the project default model; a missing default fails the call with an actionable error. The tool does not send approvals, invitations or credentials and does not install integrations.

Events are `issue.unassigned`, `issue.stalled`, `issue.overdue` and `approval.pending` (notify-only). Targets and actions are documented with `issue_escalate` in the `issues` section; the org-admin pack edits policy definitions, it does not fire a manual escalation. Defaults are 3 org policies / 8 steps, seeded once per org; a disabled unit policy falls through to the enabled org policy. The master-agent recipe is the system skill `org-admin` (`apps/server/assets/skills/org-admin`); list it in the agent's `skills` to make `load_skill("org-admin")` work. Member writes use the person's `userId` from `org_member_list`, not the actor's unit lead references.

### signals — free-form wake keys
No settings. No permission gate. Adds the `signals-usage` tail note.

| Tool | Does |
|---|---|
| `signal_fire` | Fire a key (`'<kind>:<id>'`, e.g. `deploy:done`): runs parked on it via `wait({ signal: key })` resume immediately; a run that parks later also resumes (fires are sticky per org). |

Waiting side is the core `wait` tool: `wait({ signal: 'deploy:done', timeoutMs: 600000 })`. Unfired keys wait for the timeout.

### manager — org observation
No settings. No permission gate. Read-only.

| Tool | Does |
|---|---|
| `manager_pulse` | Org snapshot: agents with today spend vs daily budget, failed threads, pending approvals, open issues, total spend today. |
| `usage_report` | Token and cost usage by day or by agent, with input/output tokens, USD and run count. |

### dashboards — dashboards and widgets
No settings. No permission gate. Destructive calls are marked in their descriptions.
Pack skill: `dashboards-widget-authoring` (a pointer to the filesystem skill `widget-creator`, which must also be granted to the agent for the full contract).

| Tool | Does |
|---|---|
| `dashboards_create` | Create an empty dashboard; returns the id. |
| `dashboards_list` | List org dashboards with widget counts. |
| `dashboards_get` | Dashboard detail: widgets, rects, docs, draft/active status. |
| `dashboards_update` | Rename a dashboard. |
| `dashboards_delete` | Delete a dashboard and all widgets (destructive). |
| `dashboard_catalog_get` | Org API catalog for widget sources: method, path template, query and response JSON Schema. |
| `dashboard_templates_list` | Starter widget templates with id, title, suggested rect and counts. |
| `dashboard_templates_get` | Full WidgetDoc of one template with the org id substituted. |
| `dashboard_widgets_validate` | Dry-run a WidgetDoc: `{ ok, issues: [{ path, message }] }`. |
| `dashboard_widgets_create` | Create a widget (rect + doc); always lands as a draft for human approval. |
| `dashboard_widgets_update` | Update rect and/or doc; a doc change to an agent-created widget returns it to draft. |
| `dashboard_widgets_delete` | Delete a widget. |
| `dashboard_widgets_move` | Batch-move widgets on the 8 px grid. |
| `dashboard_widgets_test` | Dry-run a source definition: validates url, headers, vault secrets. |

### pin-memory — pinned rules
Settings: `store` (`kv-pin`), `maxItems`. No permission gate.

| Tool | Does |
|---|---|
| `pin_set` | Upsert a pin that stays visible in the agent window: one key/text or a `pins` batch. |
| `pin_list` | List pins for this agent scope. |
| `pin_remove` | Remove pins: one key or a `keys` batch; reports removed/not_found. |

### semantic-memory — curated facts
Settings: `store` (`record-store`), `autoProjectSession`, `autoProjectLong`. No permission gate.
Adds the `semantic-memory` guidance note and, when projection is on, a `memory-semantic` note.

| Tool | Does |
|---|---|
| `memory_write` | Write curated facts (session or long): one scope/text or a `facts` batch. |
| `memory_list` | List curated facts. |
| `memory_update` | Update fact texts: one id/text or an `updates` batch. |
| `memory_delete` | Delete facts: one id or an `ids` batch; reports deleted/not_found. |

### knowledge-memory — indexed corpus
Settings: `store` (`knowledge`), `topK`. No permission gate. The tools and the `knowledge-memory` guidance note are exposed only when the run has at least one shared knowledge source; a run without shared sources sees neither (an explicit `sourceId` cannot bypass this — it must be among the shared sources).

| Tool | Does |
|---|---|
| `knowledge_search` | Search the indexed knowledge corpus. Unconfigured or unindexed setup answers with an actionable error and the exact user-facing setup steps (Sources → share → index paths/entire → reindex), never a silent empty list; `[]` means "indexed, no matches". |
| `knowledge_read` | Read a document by id from search hits; same actionable setup errors as `knowledge_search`. |

### skills — org skill management
No settings. Gates: `fs.write` for create/install/delete, `network` for install and search.

| Tool | Does |
|---|---|
| `create_skill` | Create an org skill from a description and Markdown instructions. |
| `list_skills` | List skills visible to the org across all tiers: name, origin, `installedFrom`, `updateAvailable`; no bodies. |
| `delete_skill` | Delete an org-owned skill; other tiers are refused and the error names the tier. |
| `install_skill` | Install skills into the org from a git repository. |
| `search_skills` | Search the skills.sh registry. |

### sources — project source management
No settings. Gates: `read` for `sources_list`, `write` for `sources_attach` and `sources_update`; `sources_attach` additionally always asks the user (its per-call gate presents the folder path for approval).

| Tool | Does |
|---|---|
| `sources_list` | List the project's sources (connected folders and repositories): id, name, whether it is the managed workspace, vcs, visibility (`org` \| `host`), host. |
| `sources_attach` | Connect an existing directory on the host as a project source: `absolutePath` must already exist (create it first with the shell tools), `name` defaults to the folder name, `uiVisibility` `org` (default, whole project) or `host` (only its host). Returns the created source. |
| `sources_update` | Reconfigure a connected source: `sourceId` (from `sources_list`) plus at least one of `name` / `uiVisibility`; omitted fields stay unchanged, passing neither errors (`sources_update requires name or uiVisibility`). |

Use it when the task is the source list itself: attaching a folder the owner points at, renaming sources, or narrowing visibility. Do not confuse it with the `issues` pack's `source_list`, which only picks the source an issue runs in. Attaching a source does not grant any agent access to it — sharing is the agent's `sharedSourceIds`, patched via `agents_update`; a source only becomes searchable through `knowledge_search` after the owner shares it and indexing runs. SSH sources (visible with a non-null `connectionId`) are attached from the Hosts UI, not by `sources_attach`, and expose files plus terminal only until their host becomes a fleet node.
