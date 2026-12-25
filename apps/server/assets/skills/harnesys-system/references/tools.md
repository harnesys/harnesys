# Tool catalog — every tool by group

The tools below are the built-in surface, grouped by what grants them (the same grouping the run prompt shows under `Capabilities available in this model call:`). Names and one-line purposes come from the tool definitions in `packages/harnesys/src/packs/*`. A run sees the tools its agents grant plus its host and MCP sources, narrowed by the agent's `tools` allowlist. The agent's own Tools section is authoritative for that agent; this file describes what exists in general. `tools_catalog` (from the agents group) reports the live list for the current deployment.

## Tool allowlist

`tools` is the agent's exact allowlist of tool names. `agents_create` and `agents_create_subagent` require it: call `tools_catalog` first, list only the tools the role needs (2-5 is a good target). The host resolves every listed name to what grants it; a name nothing grants fails with the nearest matches, while host/MCP/core names outside the catalog are accepted and echoed in `unverifiedTools`.

- `tools: []` is a valid empty allowlist: no project or host tools. Core tools and core services stay regardless of the allowlist: `load_tools` when `core` is on or deferred tools exist, and `load_skill`/`skills_list`/`Skill` when skills are enabled (except interactive tools the sandbox removes); host run-context tools such as `threads_history` are exempt on main-thread runs; sandboxed subagents lose the entire `agents` group.
- `disallowedTools`, mode lists, permission denies, and the sandbox are applied before the allowlist. An allowlisted tool still cannot beat them.
- Once `tools` is set, a later upgrade cannot add a tool through `agents_update`. Add the name explicitly with `agent_change_set` (your own agent needs self-administration enabled; another agent needs its owner approval) or the project UI.
- Tool-name aliases are accepted in `tools` and mode lists: `Read`→`read_file`, `Write`→`write_file`, `Edit`→`edit_file`, `Glob`→`glob`, `Grep`→`grep`, `LS`→`list_dir`, `Bash`→`shell`, `WebFetch`→`fetch` (`packages/harnesys/src/application/tool-aliases.ts`). Claude-Code-only names (`TodoWrite`, `WebSearch`, `Task`, …) have no analog and are ignored.

## Exposure: direct, deferred, `load_tools`

- Every tool defaults to `direct`: it appears in the agent's Tools section immediately.
- `deferred` tools are hidden from the Tools section; the `tools` note carries a summary only (count, per-source breakdown, `load_tools` instructions) and never names tools. `load_tools` with no names lists the deferred rows for this run — compact `{ name, exposure, state, source?, group? }`, sorted, filtered by `query`/`exposure`/`state`/`source`/`group`, paginated (`count`/`total`/`offset`/`nextOffset`) — and `load_tools(["name"])` loads the schemas for the rest of the run. `load_tools(["group:<name>"])` loads every tool of a group, for example `group:org-admin`. Unknown names and groups return the nearest matches.
- MCP server tools are created deferred by default (`packages/harnesys/src/application/mcp/create-mcp-tool.ts`), so an agent using MCP must call `load_tools` first. When the agent has a `tools` allowlist, its MCP tool names must be listed there too.
- A mode preset can preload a subset (everything outside it becomes deferred for that mode) and override single tools' exposure.
- `load_tools` is injected by the host when the run has deferred tools or `core` is on; `load_skill` and `skills_list` are injected when skills are enabled (`skillsEnabled: false` removes them). These core services do not appear in the tool tables below.

## Core loop

Host-mandated loop tools. No permission gate. Always needed for a functioning agent.

| Tool | Does |
|---|---|
| `ask_user` | Ask the human a question and park the run until the reply. |
| `map` | Queue a fan-out over a JSON array (max 32) for the graph `control:map` node; per-item template with `$item`/`$index`. A worker is a text-only model call: it sees only its item text plus the shared `instruction` — no thread history, no fan-out goal, no tools (a tool call fails that item). Items must be self-contained tasks; shared goal/context belongs in `instruction`. |
| `wait` | Park the run on a timer (1 ms–7 d), or on the **deprecated** signal mode (`signal: 'issue:<id>'`; optional `timeoutMs`, default 30 min). Do not use signals: to wake this thread when something happens, create an automation event subscription (`automation_create` without `addonId`/`kind`, `config.events`) and end the turn. Never for a spawned child — its settle report is a steering message, and a parked run holds it until the wait resolves. Top-level runs only — sandboxed delegates have no `wait`. A run cannot await its own issue execution — the tool refuses and asks to finish the turn. |
| `my_inbox` | Read the acting agent's personal notifications (`action: 'list'` marks the returned rows delivered) and acknowledge handled ids from a previous list (`action: 'acknowledge'` marks them read). Org notices are shared and never acknowledged here. |

The core pack also injects a static system-prompt guidance section explaining when to use `map`, `wait` (timer only; signal mode deprecated), `ask_user`, `my_inbox`.

## Files

Gates: `fs.read` for reads, `fs.write` for writes.

| Tool | Does |
|---|---|
| `read_file` | Read a text file with numbered lines (`N: <text>`; strip the prefix for `edit_file`); `offset`/`limit` paging, `truncated` flag. |
| `file_read_image` | Read png/jpeg/webp and show it to the model next turn; oversized files are downscaled. |
| `extract_file_text` | Extract text from PDF (text layer), DOCX, XLSX/XLS (sheets as Markdown) and CSV. |
| `write_file` | Write or create a text file, or a `files` batch; replaces an existing file unless `overwrite: false` (per entry or call-wide). |
| `write_xlsx` | Create a multi-sheet Excel workbook with bold headers and column widths. |
| `write_docx` | Create a Word document from blocks: headings, paragraphs, bullets, tables, page breaks. |
| `edit_file` | Exact string replace in file text (strip read_file `N: ` prefixes); unified diff for a single edit, counts for an `edits` batch; tolerates Unicode quote/dash variants and line-ending differences. |
| `delete_file` | Delete a file by path, a `paths` batch, or files by glob pattern (`pattern` defaults to dry-run, `dry_run: false` executes; directories need `recursive: true`). |
| `move_file` | Move or rename a file or a `moves` batch; creates the target parent directory, refuses an existing target unless `overwrite: true`. |
| `list_dir` | List directory entries under the workdir. |
| `glob` | Find files by glob pattern (`path` scans another directory, e.g. an attached source root; results stay workdir-relative). |
| `grep` | Search file contents with a regular expression. |
| `attach_file` | Attach a file to the agent reply for the user: `mode: 'copy'` (default) snapshots bytes as a thread attachment, `mode: 'link'` references an existing thread-dir or connected-source file in place (`sourcePath`/`worktreePath` + relative `filePath`). Read-gated; `name` overrides the display name. |

Batches (`write_file` `files`, `edit_file` `edits`, `delete_file` `paths`, `move_file` `moves`): business errors land in `failed[]` while valid entries still apply; an access-policy denial on any path aborts the whole call before anything executes.

## Shell

Thread shell, terminals, SSH. Gate: `process` on every tool.

| Tool | Does |
|---|---|
| `shell` | Run a shell command with cwd set to the run directory, or control a background job with `job_id` + `action` (`kill` or `write` with `data`). Unix-like commands use SHELL from the run environment (Organization Toolchain Shell, e.g. bash or zsh; fallback bash from PATH; check `$0`/version), no login rc files/user aliases or functions (only shell built-ins remain); Windows uses PowerShell. `open_in_terminal` uses a PTY login shell shared in the sidebar (not for containers); PTY output is merged into stdout and includes terminal echo of input and CRLF line endings. SSH targets run `/bin/sh -c` in the remote default directory (local cwd/PATH are not forwarded); container targets run `/bin/sh -c` with the run cwd. Every job streams full plain-text output to `outputFile` (64 MiB cap; stdout/stderr relative ordering is not guaranteed); inline stdout/stderr are previews sharing one agent output budget (total across both streams) with a marker naming `outputFile` (read more with normal shell commands such as `tail` or `sed`). Blocking timeouts move the job to the background and return `jobId` + `outputFile`; `run_in_background` returns immediately with the same. Pipe runs keep stdout/stderr separate, PTY runs merge into stdout. Self-sufficient: no other tool is needed to read, stop or feed a job. |
| `shell_check` | Check how a shell command would be gated for this agent without running it: parsed segments, nested payloads, argv suffixes, verdict (`allow`/`deny`/`ask`), matched pattern and reason, using the agent's configured shell rules. `deny` blocks; `allow` passes shell rules without extra process approval; `ask` falls through to the process permission gate. |
| `terminal` | Manage a terminal session or background job by `action` (`session` is the org-scoped name or id, also accepted as `sessionId`/`jobId`). `spawn`: start a session (PTY default or pipes, host/ssh/container; `sticky` reuses a running name) and return `{ sessionId, name?, mode, status, outputFile?, reused?, error? }`; kept across calls and shared in the sidebar; agent sessions report exit when reporting is wired. `write`: send raw stdin (`data`) and return `{ sessionId, ok, status?, error? }`; in a PTY `0x03` = Ctrl+C, `0x04` = EOF. `read`: non-destructive org session/job output as `{ sessionId, status, exitCode, output, since, nextSince, truncated, matched?, error? }`; output is budget-clipped with a marker naming the log file and continuation offset; `until` regex blocks max 30 s; new output resets the poll guard, unchanged repeats return `poll_loop_denied`. `kill`: stop a session or background job and return `{ sessionId, status, ok }`; kills a user-opened shell too. `list`: org sessions and background jobs as `{ sessions: [{ sessionId, name?, title, status, mode, origin, target, createdAt }] }`, including user-opened ones; repeated unchanged listings while a job runs return `poll_loop_denied`. `read`/`list` are reads, the others are writes. |
| `hosts_list` | Registered SSH hosts: exact connection name, address, user, last-known state, fleet-node flag. |
| `port_forward` | Open an SSH port forward as a background job with a startup probe and exit reporting. |
| `remote_copy` | Copy files over SSH through a tar pipe (push/pull) with a startup probe and exit reporting. |

A remote target names a registered Harnesys host by its exact connection name (`hosts_list` returns those names). On an SSH target only the command runs remotely in the remote default directory — file tools keep operating on the run host, and local cwd/PATH/SHELL are not forwarded. `shell` has no path gate: file-access rules apply to the file tools, not to commands, but core conduct still forbids using the shell to reach a path those tools would refuse. Deny patterns (`blocklist`) and the shell floor match every argv suffix of each operator-split segment, so wrappers such as `sudo`, `env FOO=1`, `command`, `xargs` or a flag form `--flag=value` cannot hide a denied payload; `sh -c`, `bash -lc`, `eval`, `$()` and backticks are extracted before matching, and a dynamic command with no deny verdict falls through to the process permission gate. Shell rules are available at agent and organization scope; local `shell` and `terminal` runs get the organization's effective Toolchain PATH and shell on host runs. Each `shell` call is a fresh non-interactive shell in the run cwd (`cd`/exports do not persist, no login rc or user aliases/functions); `exitCode` is the line's exit status (the last command run) with no `set -e` by default — use `&&` or start with `set -e` so a failed step stops the chain (`;` continues, and a trailing `; echo $?` becomes the last command and therefore `exitCode`); provide either `command` or `job_id` + `action` (`kill`/`write`), not both. Shell results: blocking `{ exitCode, stdout, stderr, durationMs, truncated?, outputFile? }`, background `{ jobId, mode, status, title, outputFile }`, timeout handoff `{ kind: "handoff", jobId, mode, status: "running", outputFile, hint }`, kill `{ jobId, status, ok, error? }`, write `{ jobId, ok, status, error? }`. Inline stdout/stderr share one tool-output budget (default 30 000 chars total of serialized tool result, head+tail kept); when clipped, the marker and result name the full plain-text log under the thread's `tool-outputs/` directory (64 MiB cap). Background jobs and timeout handoffs always include `outputFile`; completed background jobs (not agent-initiated kills) send an exit report naming that file and including a short output tail. `kill` on an already finished job returns `ok:false` with its status. Shell commands are not path-restricted by file-access rules, so stay within allowed workspace paths and never use the shell to bypass a file-tool denial.

## Image

| Tool | Does |
|---|---|
| `image_generate` | Generate an image from a detailed English prompt; returns the image's absolute path and attaches the image to the chat. |

## Decision

| Tool | Does |
|---|---|
| `decide` | Estimate calibrated probabilities for questions about one shared state: `boolean` → P(true); `choice` → winning key plus the full map; `score` → expected level index plus the distribution; `box` → normalized top/bottom/left/right fractions from exactly one image. Up to 16 questions per call. |

## Web

Search, HTTP, browser. Gate: `network`. Ships the `browser` skill (bypasses the agent's `skills` allowlist). Search provider and result limits follow the organization's browser settings unless the owner overrides them.

| Tool | Does |
|---|---|
| `web_search` | Web search for current information. Every entry echoes the `provider` that served it. Single `query` or batched `queries` (up to 5). |
| `fetch` | HTTP request (GET/POST/PUT/PATCH/DELETE/HEAD) for http/https URLs. |
| `browser_login` | Log the browser session into a website with an org-approved credential; the password stays in the vault. |
| `browser_credentials` | List website logins granted to this agent; use the id with `browser_login`. An empty list means the owner has granted none. |
| `browser_fetch` | One-shot page scrape to Markdown without a browser session; only on one-shot engines (obscura, lightpanda). |
| `browser` | Full agent-browser CLI surface in a thread session; load the `browser` skill for commands. |
| `browser_close` | Close the browser session and stop the engine. |

## LSP

Language server. Gate: `fs.read`.

| Tool | Does |
|---|---|
| `lsp` | Language server query by action: `diagnostics` (errors/warnings for a file), `definition` (go to definition), `references` (find references), `hover` (hover / type info). `line` and `character` are 0-based and required for `definition`, `references` and `hover`. |

The language server is rooted at the run root: files outside it are rejected — for a file in another project or a shared source, run its own checker from its directory instead.

## Agents

Fleet management. Gate: `agents` on create, spawn, handoff, update, delete; a permissions change on create/update asks the user even when `agents` is allowed. The entire `agents` pack/group (`agents_*`, `modes_*`, `mode_presets_*`, `tools_catalog`, `agent_change_*`) is unavailable to subagents (nesting ban): delegates cannot manage agents or modes.

| Tool | Does |
|---|---|
| `tools_catalog` | The live tool catalog: `scope` `deployment` (default, platform view) or `agent` (one agent's configured grants from the same source as `agents_get`, with `gate` and `verification`); default `{ tools: [names] }`, `detail: true` returns rows `{ name, description, sideEffect?, operations?, exposure?, source?, state?, group? }`; filters `query`/`exposure`/`state`/`source`/`group`; paginated `{ count, total, offset, nextOffset?, note? }` (`limit` default 100, max 500). The current run's loadable set comes from `load_tools`, not this tool. |
| `agents_list` | List agents available to the caller as `{ agents, subagents, otherSubagents?, count, total, offset, limit, nextOffset? }`: top-level org agents in `agents`, the caller's own subagents in `subagents`; subagents of other agents are hidden by default. Rows carry id, name, role, `tools` (the agent's tool allowlist), skills, mcpServers, budget, permissions, model (`{ provider, model, effort? }`), level, parent. Filter with `scope`: `visible` (default: top-level + own subagents), `org` (top-level only), `subagents` (own only) or `all` (explicit opt-in that adds other agents' subagents under `otherSubagents`). Rows omit instructions unless a filter isolates one agent or `verbose: true`. `compact: true` returns only `{ id, name, role, level, parent?, color?, avatarMode?, avatarEmoji? }` without loading full definitions. Rows are flattened in group order (`agents → subagents → otherSubagents`) then paginated with `limit` 1..500 (default 100), `offset` (default 0), and `nextOffset` when more remain. |
| `modes_list` | Org mode presets and the local modes of one agent (`agentId` defaults to you): instructions, skills, exact `tools` allowlist. `active: { modeId, source }` says which mode your current run gets and which layer binds it (`thread` = this thread's settings bind it, overriding your stored default; `agent-default`; `none` = the run gets no mode, because nothing binds one or the binding points at the built-in default or a missing id). `active` is omitted when the host cannot read the thread binding or confirm a bound id. A mode cannot hide this read-only discovery tool; an agent-level allowlist still can. |
| `modes_create` | Create a local execution mode on an agent from exact tool names (not packs). Optional `exposure` maps tool names to `direct|deferred`; `exposureDefault` sets the default for the rest of the mode. A self narrowing is written to the stored config at once and takes effect from the next run; another agent or an expansion becomes a pending owner approval. |
| `modes_update` | Update a local execution mode by id; only passed fields change and omitted `exposure`/`exposureDefault` are preserved. `tools: null` inherits every agent tool, `tools: []` removes all project tools, `permissions: null`/`exposure: null`/`exposureDefault: null` clear those maps/values. |
| `modes_delete` | Delete a local execution mode; a default pointing at it falls back to the built-in default. |
| `modes_switch` | Switch this thread to one of your local execution modes for future runs; `modeId` must be an existing local mode of the calling agent. Always a pending owner approval: this run parks unchanged, and approval starts a new run with the mode. Returns the change-set result. |
| `workspace_switch` | Move this thread to an absolute directory for future runs. `path` is absolute on this run host: a source root, a path inside a source/worktree (relative subpath included), a plain folder, or this thread directory to reset the location. A plain folder is a location only: reads and edits there still need file access rules. On an issue thread only a connected source/worktree, and no switch while the issue has an attached worktree. Always a pending owner approval: this run parks unchanged, and approval starts a new run in the new location. Returns the change-set result. |
| `mode_presets_create` | Create an org mode preset from exact tool names (not packs) with optional per-tool `exposure` overrides (`exposureDefault` is agent-local only), recorded in the org audit; installing it into an agent is a separate change. |
| `mode_presets_update` | Update an org mode preset by id (including `exposure` overrides), recorded in the org audit; built-in presets only accept `installedByDefault`. |
| `mode_presets_delete` | Delete an org mode preset by id, recorded in the org audit; built-in presets cannot be deleted. |
| `agents_create` | Create a standalone top-level agent. `tools` is required (exact names from `tools_catalog`, prefer 2-5). Omitted graph → default ReAct graph, omitted budget → `{ maxSteps: 50, policy: "ask" }`. `model` seeds missing graph nodes; when omitted, the project default model does. |
| `agents_create_subagent` | Create a one-shot delegate under the caller (no user, no `agents` pack/group tools). `tools` is required; core is not auto-added. |
| `agents_spawn` | Queue one-shot subcontracts for the graph `control:spawn` node; children always run in background and their settle reports enter the thread as steering messages that wake a new run — never wait or poll for one; per-call `budget` with `maxSteps` only, `permissions`, required `workspace` (`{kind:"source"|"worktree"|"folder", path}` absolute path, no `thread`/`inherit`), `sourcePaths`, `sourceLevels` keyed by those paths. |
| `agents_status` | Board of background subagents in this thread; `spawnId` returns one child detail (tail, `error`, `blocked`, effects, `toolUse`), and `output: true` collects the full output. |
| `agents_send` | Steer a running background subagent; the text is applied at its next safe point. |
| `agents_stop` | Stop a running background subagent; it cannot be revived. |
| `agents_handoff` | Transfer this thread to another top-level agent (`control:handoff`). |
| `agents_get` | Read the caller's (or a target agent's) exact capability view: tool grants with exposure/gate/source/state, effective mode, permissions, skills, budget, shared sources/levels, and verification issues. No id = yourself. Optional `sections[]` (`identity`, `instructions`, `budget`, `permissions`, `skills`, `tools`, `modes`, `exposure`, `sources`, `grants`, `verification`) returns only those fields. Grants filters/paging: `grantsQuery`, `grantsState`, `grantsExposure` (`direct|deferred|none|all`), `grantsSource` (`core|pack|mcp|host|all`), `grantsGroup`, `grantsSort` (`name|state|source|exposure|gate`), `grantsLimit` 1..500 (default 100), `grantsOffset`; with sections/filters the result carries `grantsTotal/grantsCount/grantsOffset/grantsLimit/grantsNextOffset?`. |
| `agent_change_set` | Request a capability change: tools, exposure, budget, skills, permissions, modeId, modes, MCP servers, plugins, shared sources/levels keyed by absolute source path, secret names. `modes` replaces the agent-local mode list (`{id, name, description?, instructions?, skills?, tools?, permissions?, exposure?, exposureDefault?}`, null clears); deleting the current default local mode requires `modeId: null` or another mode in the same change. A self change that only narrows is written to the stored config at once; an exact undo of your own most recent self-applied change likewise without approval; anything else that expands, or targets another agent, creates one owner approval. Nothing affects the current run: `effectiveFrom` is `next-run` once applied and `after-approval` while pending; a pending approval wakes the requesting thread with the outcome when the owner decides (no polling). Self changes require self-administration enabled in your own settings. Returns changeId, status, effectiveFrom, note, diff, capabilityDelta, approvalId. |
| `agent_change_revert` | Restore the exact before-state of an applied change; no new approval. Refuses if the agent changed since; deletes are not revertible. The restore does not affect the current run: `effectiveFrom` is `next-run`, it takes effect from the next run. Returns restored, effectiveFrom, note, diff. |
| `agents_update` | Patch name/role/instructions, model (rewrites the graph default node), status, executionProfileId, hooks, config, permissions. Capability fields (tools, budget, skills, defaultModeId, mcpServers, enabledPlugins, sharedSourcePaths, sourceLevels, secretNames) are rejected with a pointer to `agent_change_set`; parentId and budgetUsdDaily are owner settings in the project UI. Setting `permissions` always parks an approval ask; graph stays owner-only. |
| `agents_delete` | Remove your own delegate that is not running anywhere (always own-delegates-only). |

`agents_create` and `agents_create_subagent` accept `hooks` (lifecycle handlers, same schema as `agents_update`); `agents_list` returns them when present.

## Automations

Trigger management and event subscriptions. No permission gate. Manages trigger instances of every installed add-on without per-add-on tools, and subscribes directly to the host event bus.

| Tool | Does |
|---|---|
| `automation_kind_list` | List installed trigger kinds with `configFields`, `connection`, `limits` and `actions`, plus `org { timezone }` for cron kinds; optional `addonId` filter. `compact: true` returns only `{ addonId, addonTitle, kind, title, description? }` (keep default false when you need `configFields` for `automation_create`); paginated with `limit` 1..200 (default 50), `offset` (default 0) and `{ items, org, count, total, offset, limit, nextOffset? }`. |
| `automation_list` | List live instances with addonId, kind, label, enabled, once, archivedAt, config and target; `archived: true` lists the archive instead. `compact: true` returns `{ instanceId, addonId, kind, label, enabled, once, archivedAt, targetKind?, delivery }` (omits instructions/config/target/actions/timestamps); paginated with `limit` 1..200 (default 50), `offset` (default 0) and `{ items, count, total, offset, limit, nextOffset? }`. |
| `automation_get` | Read one instance including the full target and pre/post scripts, plus `readback` for verification. |
| `automation_create` | Create an instance for any kind; omit `addonId`/`kind` to create a platform event subscription instead (`config { events, filters? }`). Pass one input at top level (`label`, `targetKind`, optional `addonId`, `kind`, `config`, `instructions`, `workspace`, `scripts`), or `items: [...]` (1-20 inputs, mutually exclusive with top-level fields) to create several independently: each batch item returns the single result or `{ ok: false, label, error }` and the batch returns `{ created, deduplicated, items }`. `targetKind` picks the destination: `current` (this chat and you), `new` (a dedicated thread for `agentId`), `existing` (`threadId` whose members include `agentId`), `notify` (`channel`+`recipient`). `once: true` archives the instance after its first accepted fire. `clientKey` makes it retry-safe; the single result carries `delivery`, `readback` and `createdThread`. |
| `automation_update` | Patch label/config/instructions/enabled or target fields; `scripts` alone updates only scripts. `targetKind` replaces the whole target (`new` creates a dedicated thread, `notify` takes `channel`+`recipient`). |
| `automation_action` | Invoke a kind-declared action (`status`, `test`, `deliveries`, `rotate_secret`, ...) with input validated against the action `inputSchema`. |
| `automation_set_enabled` | Pause or resume an instance. |
| `automation_archive` | Stop and archive an instance: hidden from the live list, config/target/scripts/fire journal kept. Reversible. |
| `automation_unarchive` | Restore an archived instance to its previous enabled/paused state. |
| `automation_delete` | Delete an instance permanently (also works on archived rows); requires `confirm=true`. |
| `automation_events` | The event catalog for subscriptions: entries `{ name, source }`; with `name`, the entry's `payload` JSON Schema (filters are dot-paths into it). |
| `automation_fires` | The per-fire journal (7 days), newest first; filter by `instanceId`, `outcome` and `since`. |
| `automation_script_runs` | Recent pre/post script runs with status, exit code, gate verdict and output tails. |
| `automation_script_test` | Run a pre script and gate in the workspace without firing. |

The system skill `automations` documents config field types, the gate matrix and the action table; list it in the agent's `skills` to make `load_skill("automations")` work.

## Workflows

Durable multi-step orchestrations: versioned definitions (WorkflowSpec JSON), async runs, steps
(agent/decision/script/transform/branch/parallel/foreach/loop/subflow/human/wait/issueOp/notify/note/fail),
handles, validation and run control. `decision` is a System One calibrated judgment node (boolean/choice/score/box questions, no tools/permissions, not an agent; errors `decision_failed`/`decision_timeout`). No permission gate on the tools themselves; definition
permissions, run confirmation policy and use-case checks apply at the call. Injects static pack
guidance pointing at the `workflow-authoring` skill (spec contract, patterns, bundled templates,
validation fixes); grant the skill in `skills` alongside the tools. Workflow agent steps always have
this pack, `ask_user`, `map` and `wait` removed by `WORKFLOW_STEP_TOOL_POLICY`; they cannot call
`workflow_*`. Delegation tools stay available when the agent has them (narrowable via node `tools`),
and an agent step waits for spawned children and exit-reporting background jobs before completing.

| Tool | Does |
|---|---|
| `workflow_list` | List definitions with filters (`query`/`tag`/`status` draft\|active\|archived), `sort` (`updated_desc` default, `updated_asc`, `created_*`, `name_*`), pagination (`limit` 1..200 default 50, `offset`), `detail` (default false). Returns `{ items, count, total, offset, limit, nextOffset? }`; default rows are summaries without specs, `detail:true` returns full definitions, `workflow_get` reads one spec. |
| `workflow_get` | Read one definition with activeVersion/draft; optional `versionId` returns that immutable version too. |
| `workflow_create` | Create a draft definition from a WorkflowSpec (contract schema validated); validation errors return issues with path/nodeId/action. |
| `workflow_update` | Patch name/description/tags and/or the draft spec of an existing definition (at least one field); published versions stay immutable. |
| `workflow_validate` | Validate a candidate spec without saving (graph/handles/references/templates, decision questions/images, JSON Schema, limits); returns `{ valid, issues[] }` with nodeId and action. |
| `workflow_publish` | Publish a new immutable active version from the draft or a replacement spec; optional `changeNote`. |
| `workflow_archive` | Archive a definition (default) or restore with `archived: false`; blocks new runs without stopping running ones. |
| `workflow_run` | Start an async run from this thread (workflowId, versionId?, inputs, budget?, idempotencyKey?, confirm?); returns `{ run }` immediately. |
| `workflow_status` | Read a workflow run: status/outcome/verdict/usage/error, steps with attempts/pathKey/output, humanTasks, amendments, artifacts. Optional `include[]` (`run`, `steps`, `humanTasks`, `amendments`, `artifacts`) projects to those keys; omitted returns the full payload. Optional `stepOffset` (>=0, default 0) and `stepLimit` (1..500) paginate steps (requires `steps` included or include omitted) and add `stepsTotal`, `stepsCount`, `stepsOffset`, `nextStepOffset?`. |
| `workflow_events` | Read the durable `workflow_events` journal in seq order (`fromSeq`, `limit` 1..500) with `nextFromSeq`. |
| `workflow_control` | `pause`/`resume`/`stop`/`cancel`/`soft-stop` or `retry` a run (retry accepts stepPathKey/input/idempotencyKey; effects are never auto-retried). |
| `workflow_step_retry` | Retry one step by `runId` + `stepPathKey` (input?, idempotencyKey?, restart?, reason?); returns `{ step, run }`. |
| `workflow_templates_list` | List bundled/org templates with `query`/`tag` filters, `sort` (`name_asc` default, `name_desc`, `updated_*`), pagination (`limit` 1..200 default 50, `offset`), `detail` (default false); returns `{ items, count, total, offset, limit, nextOffset? }` with summaries without spec by default, `detail:true` includes full `spec`. Bundled ids are prefixed `bundled:` and include `bundled:audit-and-verify`, `bundled:fix-until-check`, `bundled:parallel-files-worktree`, `bundled:review-changes`, `bundled:research-cross-check`, `bundled:flaky-test-hunt`, `bundled:deep-research`, `bundled:human-approval-gate`, `bundled:pipeline-script-gate`, `bundled:decision-triage-gate`, `bundled:confidence-human-escalation`. |
| `workflow_template_instantiate` | Create a draft definition from a template with optional name/slug/description/tags and `specOverride` (map placeholder agentIds). |
| `workflow_export` | Export a definition with versions/dependencies as a portable `WorkflowExportDocument` (no secrets). |
| `workflow_import` | Import a `WorkflowExportDocument` with optional `agentMapping`, `overwrite`; validates embedded specs before writing. |

## MCP

MCP server management. Gate: `mcp_manage`.

| Tool | Does |
|---|---|
| `mcp` | Manage org MCP servers by action. `action: "list"` — list servers with config, cached connection status and `lastCheck`; response `{ servers, note, count, total, offset, limit, nextOffset? }`; filters: `query` (substring over serverId/transport); `includeTools` boolean controls per-server `{ name, description }` tools arrays (default true unless `compact: true`; explicit value wins over `compact: true`, false keeps `toolCount`); paginated with `limit` 1..200 (default 100) and `offset` (default 0). `action: "connect"` — register or replace a server, probe it, return its tools. `action: "check"` — health-check a server with a fresh probe (`verbose: true` includes full tool descriptions). `action: "toggle"` — enable or disable a server (`enabled` required). `action: "remove"` — remove a server entry. Actions list/check are read; connect/toggle/remove write. |

## Plan

This thread's execution plan. No permission gate. Adds the `active-plan` tail note while a plan has pending work.

| Tool | Does |
|---|---|
| `plan` | Manage the thread plan by `action`: `save` create or overwrite (overview + ordered `items`); `item_update` update item statuses by id, unique prefix or order with an optional `resultNote` (one `itemId`/`status` pair or an `items` batch); `get` read the current plan and item statuses; `delete` delete the thread plan and clear it from the inspector. |

## Threads

Thread discovery, transcripts and wakes. Gate: `read` on the history/list/read paths; `threads_wake` is a `write` and `threads_inbox` a `read`.

| Tool | Does |
|---|---|
| `threads_list` | List active (non-archived) threads in the org; `current=true` is this chat. Returns `{ threads, count, total, offset, limit, nextOffset?, currentThreadId, currentThreadInPage?, hint }`. `compact: true` omits `members` and adds `memberCount`; paginated with `limit` 1..200 (default 50) and `offset` (default 0); `currentThreadId` is always exposed so the current chat stays discoverable. |
| `threads_history` | Read older messages of this or another thread, paged with `beforeSeq`. |
| `threads_search` | Keyword search over transcripts (`scope=thread` or `scope=org`). |
| `threads_tail` | Last run-journal events of this or another thread (`threadId` optional, default: this chat; `limit` 1..100, default 20). |
| `threads_wake` | Enqueue a message for a thread's agent (`threadId`, `text` 1..8000, optional `dedupKey` 1..128). `dedupKey` is permanent per thread. Group threads are rejected. |
| `threads_inbox` | List the thread's undelivered inbox items (FIFO; `threadId` optional, default: this chat; `limit` 1..100, default 20). |
| `threads_create` | Create a thread you own: `chat` holds one agent (you), `group` needs two or more `agentIds`, `issueId` binds it to an issue. |
| `threads_update` | Update a thread you are a member of: `title`, `icon`/`color`, `policy`, `issueId` (bind or unbind). |
| `threads_delete` | Delete a thread you own permanently, with its run history, attachments and plan. |
| `threads_member` | Add or remove an agent in a group thread you are a member of by `action` (`add`\|`remove`); people stay owner-managed, personal threads hold one agent, and the last agent cannot be removed. |

The wake goes through the same queue trigger fires use: a message never interrupts a tool call or model step in progress. `references/runtime.md` covers the delivery states.

## Issues

Boards, issues, dispatch. No permission gate. Injects short pack guidance into the system prompt that points at the `issue-ops` skill (full dispatch cycle, board edges, verdicts, escalation, workflow recipes and tool field reference); tool descriptions stay tool-specific. A dispatched executor ends on the board by commenting the result or the blocker. A business result is a run-scoped verdict, not an outcome and not a card move: `issue_verdict` records `approved`/`rejected`, `won`/`lost` or another short lowercase token on the caller's active run; a `run_settled` edge filtered with `verdicts` then moves the card on settle and starts the next executor. Without a matching edge the card stays and someone moves it manually. Outcomes and verdicts are ANDed; `failed` is still a crash/budget outcome. A thread-only message is not board-visible.

| Tool | Does |
|---|---|
| `issue_board_list` | List boards with statuses (per-column `maxRunsPerStatus` override and current per-column `attempts`), board-default run cap, owning unit (`departmentId`) and automation rules. |
| `source_list` | List sources an issue can bind to (git or folder): name, absolute path, kind, default branch, workspace flag. |
| `board_create` | Create a board from a template (`dev`, `simple`, `crm`, `blank`); optional board-default run cap `maxRunsPerStatus` (default 10). |
| `board_update` | Edit name/description/color/icon and the board-default run cap `maxRunsPerStatus`. |
| `board_unit_set` | Set or clear the board owning unit (`departmentId`, `null` clears) used as the escalation start; resolve the unit id via `org_directory`. |
| `board_status` | Manage a board column by `action`: `add` a column (permanent `key`, `label`, `category` `backlog`/`started`/`finished`/`cancelled`, optional `order`/`color`/`isEntry`/`maxRunsPerStatus` run-cap override/`maxConcurrentRuns` concurrency limit); `update` a column's fields (`null` = board default, key immutable); `remove` an empty column (`confirm=true`); `reorder` from the full list of status keys. |
| `board_archive` | Archive the board (hidden from the active list) or restore it with `archived=false`; issues, columns and rules are unchanged. |
| `board_rule_save` | Create or update a rule (trigger → conditions → actions). Triggers: `status_entered` (statusKey), `issue_created`, `run_settled` with required `outcomes` (`completed`/`failed`/`budget-exhausted`/`cancelled`; cancelled matches only when listed), optional `statusKey` (source column; a pinned rule fires only while the card still sits there) and optional `verdicts` (lowercase tokens; the run must have recorded one of them, outcomes and verdicts are ANDed, and a run without a verdict never matches a verdict-filtered rule), or `script_settled` with required `step` (matching a `run_script` action step) and `outcomes` (`completed`/`failed`/`timeout`/`cancelled`), optional `statusKey` (the column where the card waits for the script) and the same optional `verdicts`/`noVerdict` filter; a `run_settled` rule with `statusKey` + a `set_status` action is a declared board edge. Conditions include `attempts` (`scope` status/assignee/rule + `op` gte/eq/lt + `value`, counting terminal runs from the execution journal). Actions include `assign` (also on `run_settled`), `redispatch` (starts a run for the current or given agent and lifts the per-status run cap once) and `run_script` (`{ step, script: { command, args?, shell?, timeoutS?, env? }, verdicts?, phase?, comment? }`: runs in the card workspace with the board-script JSON document on stdin (card context, not the script command or args) and one JSON object on stdout whose verdict matches the verdicts declared on the action; exit 0 = completed, non-zero = failed, timeout = timeout; `phase` defaults to `gate`, which suppresses the next dispatch until settled, while `effect` is a detached side effect; `comment` is `always`/`on_failure`/`never` (`on_failure` posts unless `completed`); with declared verdicts invalid/missing JSON stdout settles failed; declare verdicts and explicit reject/error/timeout branches, pin `script_settled` statusKey to the waiting column and bound repair loops with `attempts`). `preview=true` with `issueId` evaluates the payload through the real fire engine and writes nothing; a `run_settled` payload with `verdicts` is projected once per outcome × verdict, so branches that cannot co-occur in one run may both appear, while `matchedRuleIds` for the previewed rule is exact. Preview `dispatch` reports `waiting` for a resolved gate script (even without assignee), `blocked` when an active gate already blocks the card's current column (even if the payload also has a gate script), ignores the old column's gate when previewing a move elsewhere, and `none` when no agent would be assigned. An unsaved preview rule uses the stable preview-only id `00000000-0000-4000-8000-000000000000` in `matchedRuleIds`/`scripts[].ruleId` (top-level `ruleId` stays null). A save without `preview` returns `{ board, flow: { mode, warnings } }`: `flow` is the board's settle graph after the change and `mode` is `flow` or `manual`. In `flow` mode the pipeline is ready only when `warnings` is empty; each warning names the column or rule at fault and the fix. `manual` declares no transition and carries no graph warnings, but still reports script-dead-ref, script-duplicate-step and script-missing-branch. Read `flow.warnings` after every save. |
| `board_rule_delete` | Delete a rule; requires `confirm=true`. Returns `{ deleted: true, board, flow: { mode, warnings } }`: the rule is gone and `flow` is the same settle-graph audit a save returns, so read `flow.warnings` here too. |
| `board_flow_get` | Read-only flow projection of one board, derived from the board list on every call; nothing is stored or written. Optional `include[]` (`nodes`, `edges`, `scripts`, `workflows`, `maxConcurrentRuns`) projects to `boardId`, `mode`, `warnings` plus the selected sections; omitted include returns the full flow. `boardId` comes from `issue_board_list`; an unknown or archived board is refused. `mode` is `flow` when at least one enabled `run_settled` rule carries `set_status` (the platform moves the card on settle), otherwise `manual` — a board with only an assign-only retry rule, or none, is `manual` and carries no graph warnings (script warnings still apply). `nodes` are the columns with `statusKey`, `label`, `category`, `entry`, `maxRunsPerStatus` (`null` = board default) and `assignTarget` — the raw, unresolved target of the first enabled `status_entered` `assign` rule by position, `null` when the column has no executor. `edges` list every `run_settled` rule that moves or re-runs a card, disabled rules included with `enabled: false`: one edge per `set_status` target, plus one retry edge for an assign-only rule. Fields: `kind` (`run_settled`), `fromStatusKey` (`null` = global legacy rule that applies in every column), `outcomes`, `toStatusKey` (`null` exactly on a retry edge; otherwise the target column), `assignTarget`, `conditions`, `ruleId`, `enabled`, `retry`, `verdicts` (`null` when the edge has no verdict filter, otherwise the declared tokens). `scripts` list every `run_script` action: `step`, `ruleId`, `enabled`, `phase` (`gate`/`effect`), `command`, `verdicts`, `statusKey` (`null` when unpinned) and `branches` (matching `script_settled` rules with `ruleId`, `enabled`, `outcomes`, `verdicts|null`, `noVerdict`, `fromStatusKey`, `toStatusKey`, `assignTarget`). `warnings` are graph checks in `flow` mode plus script warnings on every board, each with `kind`, an actionable `message` and its subject: `dead-ref` (an edge's source or target column no longer exists, so the engine skips the rule at fire time), `global-edge` (enabled edge without a source column), `ambiguous-edge` (one rule with several `set_status` targets, or one source column and outcome mapping to different targets — a global edge and a pinned edge on the same outcome are compared too, while disjoint `verdicts` lists and complementary `attempts` bounds on one scope never overlap), `dead-end` (started column with an executor but no enabled settle edge of its own or from a global rule), `missing-executor` (started column with no enabled `status_entered` assign rule, so a card moved there starts no run), `missing-outcome` (started column whose enabled edges do not cover all four outcomes; carries `missingOutcomes`), `conflicting-assign` (two or more unconditional `status_entered` assign rules in one column), `unbounded-cycle` (enabled `set_status` edges form a cycle and no edge leaving it carries an `attempts` condition, so only the column run cap stops the repeat; carries `statusKeys` and `ruleIds`), `script-dead-ref` (a `script_settled` trigger names a `step` no enabled `run_script` action declares), `script-duplicate-step` (two or more enabled `run_script` rules declare one `step`; carries `step` and `ruleIds`), `script-missing-branch` (an enabled gate step has no enabled `script_settled` rule; completion re-reconciles while failure/timeout/cancellation blocks the card; carries `step` and `ruleId`); all script warnings are reported on `manual` boards too. An enabled global edge counts as an outgoing edge for every started column, so it prevents a false `dead-end`/`missing-outcome`. Loops are intended but must be bounded. A `board_rule_save` or `board_rule_delete` response carries the same audit as `flow: { mode, warnings }`; this call adds `nodes`, `edges` and `scripts`. Read it after every change and fix its warnings before testing a card. |
| `board_watchdog_set` | Create or update the board watchdog: a board-scope `issue.status_aged` escalation policy for one board you manage. `statuses` is the watched column set (1–N, must not overlap another watchdog in the same scope); each step fires `afterMinutes` after the card entered its current status with a `notify` / `assign` / `set_status` action (`assign` starts the agent in a started column). Omit `policyId` to create; pass it to edit. Unit- and org-scope policies stay org-admin surface. |
| `board_delete` | Delete a board and all its issues; requires `confirm=true`. |
| `issue_create` | Create an issue in the entry status unless `statusKey` is given; assign `assigneeActorId`; `sourcePath` (absolute source root) binds the run location (omitted = organization default source, and the result carries a `warning` naming connected repositories when they exist); open blockers suppress agent firing and the result carries `fireSuppressed`; `clientKey` makes a create retry-safe per board (a repeat returns the existing card with `created:false` and fires nothing). |
| `issue_move` | Move to any status; a move by the card's own active run is a self-handoff — accepted, the target column resolves the next owner, the active execution becomes `handoff`, the result reports `dispatch.state = "handoff"` (`dispatch.runId = null`) and the next run starts only after that run settles; no `stopActiveRun` parameter, and a move that would dispatch another agent while a run is active returns the active-execution conflict. On a board with a declared edge for the current column, outcome and verdict, the platform moves the card on settle, so `issue_move` is the manual exception. Moving into a finished/cancelled status stops the active run and posts a `Run stopped` comment (a run moving its own card into a finished status is exempt; a cancelled status stops it too); optional assignee override and comment; moving out of a column waiting on a gate cancels that active gate (stale result ignored); `preview=true` (single issue only) runs the preflight and writes nothing — a self-move preview or resolved gate script reports `waiting`, an active gate in the current column `blocked`. |
| `issue_update` | Edit fields, labels, assignee (`assigneeActorId`; `unassign` clears), due date (`clear`), or board. Changing assignee in a started column may start a run unless a running/unhandled script gate blocks it with `blockedReason`; it may bypass a settled failed gate, never a running/unhandled script. |
| `issue_assign` | Assign an actor, unit lead or the assignee unit lead; returns the resolved assignee and dispatch state; `stopActiveRun` must be explicit. Assigning an agent in a started column may bypass a settled failed script gate, while a running/unhandled gate blocks with `blockedReason`. |
| `issue_escalate` | Preview the applicable escalation policy; fires only with `confirm=true`; `advance=true` skips unresolved earlier steps but never a claimed/in-flight step. |
| `issue_archive` | Archive issues to hide them from the board (`archived=false` restores); batch via `issueIds`. Archiving cancels active scripts for the card with `script cancelled: issue archived` and returns the current snapshot after cancellation; restore never replays old script results. |
| `issue_nudge` | Re-fire the assignee on a started-status issue and return `{ issue, outcome, retryAt, message }` (`fired`/`queued`/`thread-busy`/`waiting`/`failed`); a running/unhandled script gate returns `failed` with its `blockedReason`, while a settled failed script gate can be bypassed by nudge; the run cap applies (nudge is not an explicit cap lift). |
| `issue_redispatch` | Force a fresh dispatch attempt on a started-status issue (clears `blockedReason`/`retryAt` on success; may bypass a settled failed script gate, but a running or unhandled script gate still returns the card blocked with `blockedReason`, even without an assignee) and lift the run cap once. |
| `issue_get` | Full issue view; optional `include[]` (`comments`, `subtasks`, `dependencies`, `dependents`, `attachments`, `rules`, `escalation`, `lastEscalation`, `scriptRuns`, `workflowRuns`, `next`, `dispatch`) projects to selected top-level sections and keeps `next`/`dispatch` inside `issue` only when listed; omitted include returns full detail. Full issue view: comments, subtasks, dependencies, attachments, board rules, recent `scriptRuns` (script step runs with status, outcome, verdict, exitCode, durationMs, summary, diagnostics, output tails, cwd, matchedRuleId and handledAt), dispatch state (an agent state may be `handoff`: the run moved the card and the next run waits for settle), `attemptsByStatus`/`attemptsByAssignee`/`lastRun` (the settled run, including `verdict` when it recorded one)/`inStatusSince`, `escalation` (applicable `issue.status_aged` watchdog with next step, measured from the effective SLA anchor — the status entry, or the last blocker close when later — and `null` while the card has open blockers), `lastEscalation` (the most recent watchdog event recorded for the card — policy, step, action, detail, claimed/finished time — including a step that already moved it out of the watched column) and `reason` (closed inactivity code). `next` projects the current state: `onSettle` lists the settle rules that match the card's current column per outcome, with `targetStatusKey` (the rule's first `set_status` target, `null` when the rule only re-assigns and the card stays in place), `verdicts` (`null` when the rule has no verdict filter) and the assignee each would set; read the rule in `issue_board_list` for its conditions and other actions; a pinned edge applies only to its source column, and a card moved mid-run does not fire another column's edges — `onStatusEntry` (what fires on entering the current or a chosen `statusKey`), `watchdog` and `cap` (effective per-status run limit and current attempts). |
| `issue_verdict` | Record the business result of the caller's current run: `{ issueId, verdict, note? }`. `verdict` is a short lowercase token (`approved`/`rejected`, `won`/`lost`, …); one call per run (a later call in the same run replaces it, a settled run cannot change). `note` is optional and is posted as a normal comment. The card does not move — `run_settled` rules filtered by `verdicts` move it on settle. Only the run working on the card can record it: no active run of the caller, another agent's run, or an already settled run returns a typed error. |
| `issue_list` | Query rows: filter by board/status/`assigneeActorId`/`assigneeKind`/label/priority/type, `sort` (createdAt|updatedAt|priority|title, default createdAt asc) + `dir`, `offset`/`limit`; archived issues hidden unless `includeArchived=true`. Paginated `{ items, count, total, offset, nextOffset?, note? }` of whole rows (actor refs without avatars); each row may carry `reason` (why the card stands), `inStatusSince`, `lastRun` (the latest settled execution: `outcome`, `stopReason`, `verdict`, `settledAt`, `agentId`, `ruleId`) and, when it has outgoing dependency edges, `dependencies` (`dependsOnIssueId` + `type` `blocks`/`relates`/`duplicate`), so one list call reads a whole board's dependency graph. |
| `issue_comment` | Add a comment as this agent. |
| `issue_dependency` | Add or remove a `blocks`/`relates`/`duplicate` dependency. |
| `issue_attachment_add` | Attach a file: `sourceRoot` (absolute source root) + `filePath` (relative) for a live source pointer, or omit `sourceRoot` to snapshot `filePath` from the run root. |
| `label` | Manage dispatch labels by `action`: `list` labels, `create` a label (one title/color or a `labels` batch), `delete` a label or `labelIds` batch (irreversible, requires `confirm=true`). |

Bulk writes take a batch field instead of repeated single calls: `issue_create` `issues`, `issue_move` `moves`, `issue_update` `updates`, `issue_archive` `issueIds`, `issue_comment` `comments`, `issue_dependency` `links`, `issue_nudge` `issueIds`, `issue_attachment_add` `attachments`, `label` (action `create`) `labels`, `label` (action `delete`) `labelIds`.

## Directory

Organization structure and people. Opt-in, read-only. Owner/UI writes require `member.manage`. Not on by default: the owner grants the directory tools to the agent. Adds a `team` tail note at run start.

| Tool | Does |
|---|---|
| `org_directory` | Read people, agents and units by `action` (default `directory`). `directory`: list people, agents and units; `query` matches display name, handle or unit name; `kind` filters people/agents; `departmentId` limits to a subtree; actor rows carry `id` (assignment/escalation target), `agentId` (`agents_spawn`/`agents_update` target), `units`, `status`, `openAssignments`. `unit`: read one unit by `departmentId` — unit fields, `lead`, `members`, `parentChain`. `chart`: read the unit tree — roots without `departmentId`, or that unit's subtree with it. |

Actor rows carry two ids: `id` for assignment/escalation/notifications, `agentId` for `agents_spawn`, `agents_update`, `org_agent_owner_set`. Use the matching id for the job.

## Org-admin

Root-level organization configuration. Opt-in; grant it only to the one master/configuration agent the owner designates — it is not a worker surface. Host/main runtime only (the fleet path does not register these tools). Writes run through the structure, membership, agent-registry, board and escalation paths.

| Tool | Does |
|---|---|
| `org_unit_create` | Create a unit with optional parent and lead; duplicate names, cycles and depth beyond 20 are refused. |
| `org_unit_update` | Patch name/kind/description/parent/lead; `leadActorId: null` clears the lead. |
| `org_unit_delete` | Delete a leaf unit (`confirm=true`); refused with children. |
| `org_unit_member_add` | Add an actor with `role` (`lead`/`deputy`/`member`) and `isPrimary`. |
| `org_unit_member_update` | Change role/primary flag; demoting a lead promotes the earliest active deputy. |
| `org_unit_member_remove` | Remove one membership; a lead removal runs deputy promotion. |
| `org_unit_chain` | Read the chain from a unit in `accountable` or `any` mode. |
| `org_actor_primary_unit_set` | Set or clear (`null`) an actor's single primary unit. |
| `org_member_list` | List people with `userId`, login, name, capabilities and derived role preset. Without params returns the raw array; with any of `query` (login/name/userId substring), `role` (owner|admin|operator|viewer|custom), `limit` 1..200 (default 100) or `offset` (default 0) returns `{ items, count, total, offset, limit, nextOffset? }`. |
| `org_member_update` | Set a role preset or replace the full `capabilities` set (exactly one); last-owner guard. |
| `org_member_remove` | Offboard a person (`confirm=true`); revokes sessions, departs the actor, removes units and unassigns open cards. |
| `org_agent_owner_set` | Set or clear (`null`) an agent's owner. |
| `org_board_unit_set` | Set or clear (`null`) a board's owning unit. |
| `org_escalation_policy_list` | List org/unit policies with steps, `enabled` and `effectiveFrom`. |
| `org_escalation_policy_create` | Create one policy per event and scope with 1–10 steps. `issue.status_aged` also takes `statuses` (non-empty, duplicate-free status keys; overlapping sets in one scope are refused with the conflicting policy id). |
| `org_escalation_policy_update` | Patch name/enabled/steps (and `statuses` for `issue.status_aged`); scope and event are immutable. |
| `org_escalation_policy_delete` | Delete a policy and its steps (`confirm=true`). |
| `org_escalation_policy_preview` | Resolve every step's targets with `status` before enabling a policy. |
| `org_escalation_events` | Read the escalation history for one subject, newest first. |
| `org_team_bootstrap` | Host-only one-call bootstrap (units, agents, a board with statuses/rules, unit escalation policies) in one transaction; `idempotencyKey` replays the result. |

The master-agent recipe is the system skill `org-admin` (`apps/server/assets/skills/org-admin`); list it in the agent's `skills` to make `load_skill("org-admin")` work.

## Signals

Deprecated free-form wake keys. No permission gate. Injects the static `signals` deprecation guidance into the system prompt.
Do not use for new work: wake a thread with an automation event subscription
(`automation_create` with `config.events`, target this thread) instead — the `automations`
skill has the recipe.

| Tool | Does |
|---|---|
| `signal_fire` | Deprecated. Fires a key (`'<kind>:<id>'`, e.g. `deploy:done`) so legacy runs parked via `wait({ signal: key })` resume (fires are sticky per org). New work uses an automation event subscription. |

## Manager

Org observation and Lab evaluation workspace management. Eval Lab mutation tools change eval data only (suites, variants, experiments, runs, verdicts); `eval_promote_variant` is the one agent-affecting call and is approval-gated. Use the `workspace-ops` skill for the full optimization loop (discover coder → create variants → compare against OpenCode → inspect failures → iterate → promote).

| Tool | Does |
|---|---|
| `manager_pulse` | Org snapshot: agents with today spend vs daily budget, failed threads, pending approvals, open issues, total spend today. |
| `usage_report` | Token and cost usage by day or agent (`groupBy day|agent`, default) over an optional `from`/`to` window, or per issue (`groupBy issue`: key = issueId, name = title) or per run (`groupBy run`: key = runId, each row also carries `statusKey`, `nodeId`, `outcome` and `stopReason`). Rows carry input/output tokens, USD and run count; by agent they also carry name and level. `costUsd` 0 with `unpriced > 0` means "not priced"; `zeroPriced` counts confirmed zero-rate rows. Paginated: `limit` 1..500 (default 100), `offset` (default 0); `count`/`total`/`offset`/`limit`/`nextOffset?` metadata is added when limit/offset is supplied or rows are truncated. |
| `issue_export` | Export full issue chains for one board over a required `from`/`to` window (bound by issue creation time; no whole-board export): fireTrail, comments, attachments, runs (agent, requestedStatus, outcome, stopReason, settledAt, `verdict` — the business result the run recorded, `null` when none — per-run `costUsd`) and total issue cost. Optional `statusKey` filters by current status; archived issues included. Paginated (default 50, max 200): page with `offset` until `offset >= rowsTotal`. |
| `eval_list_presets` | List built-in evaluation suites (presets) available in this workspace, optionally filtered by tag; returns key, name, version, description, caseCount, defaultRepeats and judge/command check flags. |
| `eval_get_preset` | Read one built-in preset in full: summary fields, hash and the complete suite definition (cases, prompts, fixture workspaces, criteria, scoring, requirements). |
| `eval_list_suites` | List custom and imported eval suites in this workspace with id, name, latestVersion, caseCount, tags and judge/command flags. |
| `eval_get_suite` | Read one saved suite (specific or latest version) with its full definition, hash and availableVersions. |
| `eval_create_suite` | Create a custom suite for task-specific evals from a full definition (1–25 cases, prompts, fixture/workspaceRef setup, limits, criteria including command/judge, scoring, requirements). Returns suiteId, name, latestVersion, caseCount. |
| `eval_fork_preset` | Fork a built-in preset into an editable custom suite under a new name. |
| `eval_create_suite_version` | Create the next immutable version of a saved suite from `baseVersion` + full definition (after adjusting prompts, fixtures or criteria). |
| `eval_import_suite` | Import a portable `harnesys.eval-suite` artifact (command criteria rejected for imported suites). Suite names are unique per workspace, so rename `definition.name` before re-importing an existing suite. |
| `eval_export_suite` | Export a saved suite version as a portable artifact. |
| `eval_list_runners` | List external CLI runners on the server host (`opencode`, `codex`) with availability, versions and unavailableReason; binaries resolve through the workspace Toolchain PATH (extra PATH directories and overrides included). |
| `eval_list_runner_models` | Search/list an external runner's model catalog with variants/efforts (query filter, limit default 50 max 200, total/truncated). |
| `eval_list_variants` | List saved agent configuration variants, optionally filtered by `agentId` (`limit` default 20 max 50). Immutable snapshots; never changes an agent. |
| `eval_get_variant` | Read one variant in full: metadata, patch and immutable snapshot (instructions, role, skills, config with tools/packs/model, hooks, budget, mode, workspace ref). |
| `eval_diff_variant` | Diff a variant against its source agent/variant/base with field-level before/after changes. |
| `eval_create_variant` | Create an immutable variant from an existing agent, another variant or an empty base with whitelisted patch fields (instructions, role, model, skills, tools, packs, defaultModeId, budgetUsdDaily, executionProfileId, defaultWorkspaceRef, configPatch). Does not modify any agent. |
| `eval_create_experiment` | Create a Lab experiment on a preset/custom suite with `variants` (saved variantIds or inline sourceAgentId+patch) and/or `participants` (agent/variant/external targets with optional labels). Supports repeatCount, options, budget, iterationOfBenchId; starts by default (start=false creates a draft). Returns benchId, deepLink, status, variantIds, participants, planned trialCount, warnings. Promotion is never automatic. |
| `eval_add_participant` | Add a column (agent/variant/external runner with model/effort/variant) to a draft experiment with optional label; returns all participants. |
| `eval_update_participant` | Change a column's target/label before it has runs. |
| `eval_remove_participant` | Remove a column with no runs from a draft experiment. |
| `eval_start_experiment` | Start a draft experiment (or resume planning), creating and dispatching its planned trials. |
| `eval_rerun_experiment` | Rerun all cases/repeats for all columns as fresh attempts; any stored verdict is reset to pending (notes cleared). |
| `eval_run_participant` | Run or retry one column's planned trials; any stored verdict is reset to pending (notes cleared). |
| `eval_retry_trial` | Retry one settled trial (column × case × repeat); any stored verdict is reset to pending (notes cleared). |
| `eval_cancel_participant` | Cancel queued and active runs for one column only. |
| `eval_get_experiment` | Compact report: progress, verdict, per-participant aggregates with targets, top failures, flaky cases, pending grades, recommendedParticipantId (best success/score, tie-break lower cost then steps) and recommendedVariantId; `includeTrials` adds up to 20 trial summaries. `promotionHint` reminds promotion needs owner confirmation. |
| `eval_wait_experiment` | Wait up to timeoutMs (default 15000 max 60000) for a running experiment to finish; returns the compact report plus waitedMs/timedOut. |
| `eval_compare_variants` | Compare participants by case outcomes and aggregate deltas against baseline: success rate, mean score, cost, steps, wall time, tool errors, artifact stability; optional participantIds narrows the set. |
| `eval_get_trial_trace` | Inspect one trial: per-criterion scores/rationale, failure diagnosis taxonomy/hints, bounded finalText, normalized event timeline without reasoning tokens (maxEvents 20–100), compact toolCalls (name, sanitized args, result/ok/error) and injected memoryNotes (memory-semantic/memory-pin facts); no raw transcripts. |
| `eval_grade_trial` | Run configured deterministic and judge graders for one trial (`trialId`) or all trials missing automatic scores; returns gradedCount, skippedCount and per-trial skippedReason/judgeUnavailable. |
| `eval_set_verdict` | Record verdict on a completed experiment: outcome pending/winner/tie/inconclusive, winnerParticipantId for winner, optional notes. |
| `eval_cancel_experiment` | Stop a running experiment: cancels queued and active trials. |
| `eval_list_experiments` | List recent Lab experiments (`limit` 1–20; archived omitted unless `includeArchived: true`) with title, status, created time, origin and deepLink. |
| `eval_promote_variant` | Approval-gated apply of a winning variant snapshot to an existing agent (`target {kind:"existing",agentId}`) or a new agent (`target {kind:"new",name,...}`); `confirm: true` required. Only for explicit owner-confirmed promotion; returns variantId, agentId, promotionId. |

## Dashboards

Dashboards and widgets. Destructive calls are marked in their descriptions. Ships the `dashboards-widget-authoring` skill (a pointer to the filesystem skill `widget-creator`, which must also be granted for the full contract).

| Tool | Does |
|---|---|
| `dashboard` | Dashboards by `action`: `list` (id, name, widget counts; read), `get` (`dashboardId`; full detail with widgets, rects, docs, draft/active status; read), `create` (`name`; returns the id; write), `update` (`dashboardId`, `name`; rename; write), `delete` (`dashboardId`; deletes the dashboard and all widgets; destructive write). |
| `dashboard_catalog_get` | Org API catalog for widget sources: method, path template, query and response JSON Schema. Pass `id` for one entry; `compact: true` omits the heavy `querySchema`/`responseSchema` fields; `fields[]` projects selected top-level fields (`id`, `label`, `description`, `method`, `path`, `querySchema`, `responseSchema`, `invalidatedBy`; compact applies before fields). Paginated: `limit` 1..200 (default 100), `offset` (default 0); returns `{ items, count, total, offset, limit, nextOffset? }`. |
| `dashboard_template` | Starter widget templates by `action`: `list` returns templates with id, title, suggested rect and counts; `get` (`id`) returns the full WidgetDoc of one template with the org id substituted. |
| `dashboard_widgets_validate` | Dry-run a WidgetDoc: `{ ok, issues: [{ path, message }] }`. |
| `dashboard_widget` | `action: "create"` creates a widget (rect + doc), always landing as a draft for human approval; `action: "update"` edits rect and/or doc of an existing `widgetId`, and a doc change to an agent-created widget returns it to draft. |
| `dashboard_widgets_delete` | Delete a widget. |
| `dashboard_widgets_move` | Batch-move widgets on the 8 px grid. |
| `dashboard_widgets_test` | Dry-run a source definition: validates url, headers, vault secrets. |

## Memory

Three memory surfaces, each its own group.

Pin-memory (pinned rules):

| Tool | Does |
|---|---|
| `pin` | Manage pins by action: `set` upserts one `key`/`text` or a `pins` batch; `list` returns the raw pin array without params, or a key-sorted `{ items, count, total, offset, limit, nextOffset? }` envelope with any of `query` (key/text substring), `limit` 1..200 (default 100) or `offset` (default 0); `remove` removes one `key` or a `keys` batch and reports removed/not_found. `set` and `remove` are writes; `list` is a read. |

Semantic-memory (curated facts):

| Tool | Does |
|---|---|
| `memory_read` | Read curated facts by action: `search` by `query` (optional `k`, `minScore`, `scope`) returns compact rows (id, key, size, updatedAt, access count, embedding state, first line); `get` reads one fact in full by `id` or `key` (pass `scope` when a key exists in both scopes); `list` lists facts (`compact: true` returns curation rows without full texts, `includeArchived` shows archived and superseded). |
| `memory_write` | Curate facts (session or long) by action: `write` stores one `scope`/`text` or a `facts` batch; `update` edits fact texts by `id`/`key` or an `updates` batch; `merge` combines `ids` into one keyed `key`/`text` fact and supersedes them; `delete` archives by `id`/`key` or an `ids`/`keys` batch (archived facts are purged after 7 days, `purge: true` deletes permanently) and reports deleted/not_found. |

Knowledge-memory (indexed corpus). The tools are exposed only when the run has at least one shared knowledge source:

| Tool | Does |
|---|---|
| `knowledge_search` | Search the indexed knowledge corpus. Unconfigured or unindexed setup answers with an actionable error and the exact setup steps, never a silent empty list; `[]` means "indexed, no matches". |
| `knowledge_read` | Read a document by id from search hits; same actionable setup errors as `knowledge_search`. Optional `offset` (>=0) and `maxChars` (1..100000) read a slice; the response then includes `totalChars`, `offset` and `nextOffset?`. |

## Skills

Org skill management by action. Gates: `list` is read-only; `search` needs `network` (read); `create` and `delete` need `fs.write` (write); `install` needs `network` and `fs.write` (write).

| Tool | Does |
|---|---|
| `skills` | `action: create\|list\|delete\|install\|search` with a flat schema. `create` takes `name`, `description`, required `whenToUse` and `instructions`. `list` returns compact rows across tiers (`tier` `org\|system\|host\|source\|plugin`, `query`, `limit` 1..200 default 100, `offset` default 0) as `{ skills, count, total, offset, limit, nextOffset? }`; `installedFrom` and `updateAvailable` included, no bodies. `delete` takes `name` and refuses non-org tiers with the tier named. `install` takes `source` (git URL or `owner/repo`), optional `ref`, `skill` or `all`. `search` takes `query` and optional `limit` (default 10, max 50) and searches skills.sh. |

## Sources

Project source management by action. `list` is read-only; `attach`, `attach_git` and `update` are writes. Attaching (`attach`, `attach_git`) always asks the user (its per-call gate presents the folder path for approval).

| Tool | Does |
|---|---|
| `sources` | `action: list\|attach\|attach_git\|update` with a flat schema. `list` returns the project's sources (connected folders and repositories): name, absolute path (or null with `pathUnavailable` when unavailable on this host), kind (`git`/`folder`), host/connection names, whether it is the default source, visibility, vcs, default branch; never returns ids. `attach` connects an existing directory on this host as a project source (`absolutePath` must already exist); optional `name` (defaults to the folder name), `host` (fleet node or SSH connection name; omit for this machine) and `uiVisibility` (`org` default or `host`). `attach_git` clones a Git repository: `url` required, optional `destinationPath` (omitted defaults to `sources/<folder-name>` on the chosen host), `name`, `host` (fleet node name; SSH hosts are not supported for git), `branch`, `credRef` and `uiVisibility`. `update` reconfigures a connected source: `path` (absolute source root) plus at least one of `name` / `uiVisibility`. |

Use it when the task is the source list itself. Do not confuse it with the issues group's `source_list`, which only picks the source an issue runs in. Attaching a source does not grant any agent access to it — sharing is the agent's `sharedSourcePaths`, patched via `agent_change_set` (or the agent editor).
