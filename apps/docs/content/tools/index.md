---
title: "Tools overview"
order: 0
description: "How Harnesys defines, grants, discovers, gates and executes agent tools."
---

# Tools overview

A tool is a named, schema-typed operation an agent can call during a run. Tools are defined in code with a `ToolDefinition` (`packages/harnesys/src/ports/tools.ts`): a unique `name`, a model-facing `description`, a JSON Schema `input`, an optional `outputSchema`, an optional `gate`, and metadata used for policy and catalog listings (`group`, `operations`, `sideEffect`, `exposure`, `source`, `interactive`, `revealsTools`, `guidance`). A tool's `execute(input, ctx)` returns a JSON-serializable value or throws.

## How tools work

At the start of each model step, the runtime resolves the tools granted to the agent, hides deferred tools that are not loaded in this run, sorts the visible names, and sends their wire schemas to the model together with a `Capabilities available in this model call:` section grouped by tool `group`. When the model emits a tool call, `runSingleToolCall` (`packages/harnesys/src/application/tool-approve.ts`) runs the same sequence for every call:

1. **Lookup** — an unknown name returns an error naming the nearest registered tools, or the exact reason it is withheld (not granted, deferred, permission-denied, runtime-unavailable, misconfigured).
2. **Schema validation** — Ajv validates the arguments against the tool's `input` schema; failures are formatted into one message with paths, allowed values and hints.
3. **Tool gate** — a tool-provided `gate(input, ctx)` can return `deny` (blocks with its reason), `ask` (parks for approval, with an optional file subject), or `allow`. File tools use this for path access, `shell` for command rules, `sources` for attach approval, `browser_login` for a forced ask.
4. **Permission policy** — the effective gate for `tool:<name>` or `tool:<name>:<action>` is resolved; explicit `deny` blocks the call, `ask` parks for approval, `allow` skips the permission prompt. A tool gate `allow` also passes without a separate tool-policy approval unless an explicit action policy says otherwise.
5. **Hooks** — `PermissionRequest` runs before a permission prompt is created; `PreToolUse` can block, ask, or rewrite input.
6. **Execution** — the tool runs with a `ToolContext` (`cwd`, `paths`, `signal`, `fileAccess`, `loadedTools`, `toolOutput`, `runControl`, `process`, and scope ids).
7. **Post-processing** — `PostToolUse` can replace output; repeated unchanged poll observations are denied with `poll_loop_denied`; loaded deferred tool names are recorded in run state; output is redacted/clipped/spilled, optionally screened by the content guard, and returned as a `tool` message.

Errors thrown by `execute` become tool results with `isError: true` and the error message (plus a JSON line of `details` when the error carries it). A user-denied approval is different: the tool does not run and the result is `skipped: true`, `isError: false`, with text such as `denied by user`. `ask_user` and `wait` throw interrupts that park the run rather than returning a tool message.

Batch steps (`executeToolCall`) run calls sequentially whenever a call has a mutating side effect (`write`, `destructive`, `financial`, `communication`), even if `parallel` was requested; read-only batches may fan out up to the step's concurrency limit. Results are checkpointed in run state so a resumed approval does not re-run already completed calls.

## Tool packs

Tools come from four sources, recorded on each definition as `source`:

- **Built-in packs** (`pack:<name>`) — registered by the host from `packages/harnesys/src/packs/*`. Each pack declares a `meta.tools` catalog, an optional `specSchema`, optional skills and instructions, and `create(ctx)` returns its live tool definitions. Host-injected core services (`load_tools` when `core` is on or deferred tools exist; `load_skill`, `skills_list` and the `Skill` alias when skills are enabled) are registered under source `pack:core`.
- **Host tools** (`host`) — the runtime's `baseRegistry` (plugin/runtime-provided tools).
- **MCP servers** (`mcp:<serverId>`) — tools discovered from granted MCP servers, exposed as `<serverId>__<toolName>` with group `<serverId>`, operations `['mcp']`, and deferred exposure by default.
- **Add-on tool packs** — manifest `tool-pack` contributions registered under `<addonId>.<pack>`, exposing each tool as `<pack>_<tool>`.

An agent is granted tools by its `packs` map (pack name → `true`/`false`/`null` or `{ spec, disabledTools, exposure }`), its `tools` allowlist, its mode, and its MCP server list. `core`, `files` and `shell` are the legacy defaults when no explicit capability map exists. The allowlist is exact: when `tools` is set, only those names (plus core services and core-pack tools when `core` is on) remain. `disallowedTools`, mode exclusions and the sandbox are applied before the allowlist, so an allowlisted tool cannot bypass them. Tool-name aliases (`Read` → `read_file`, `Bash` → `shell`, `WebFetch` → `fetch`, and others) are canonicalized in allowlists, modes and `load_tools`.

The pack list, settings and per-pack tool sets are on [Tool packs](/tools/packs/).

## Tool discovery

Agents discover tools through four mechanisms:

- **System prompt capability list** — every visible tool is listed by its tool `group`, not by registry source. Pack instructions and tool-gated prompt guidance are rendered only from tools actually visible in that model call.
- **`tools_catalog`** — the live deployment catalog (default scope) or one agent's configured default-mode snapshot (`scope: "agent"`). It reports exact tool names, descriptions, `sideEffect`, `operations`, `exposure`, `source`, `state`, `group`, and supports `detail`, filters (`query`, `exposure`, `state`, `source`, `group`) and pagination. Unknown names in `agents_create` or `agent_change_set` fail with nearest matches.
- **`load_tools`** — lists the current run's deferred and withheld tools and loads deferred schemas by exact name or `group:<name>` alias. See [Deferred tools](/tools/deferred/).
- **Skills** — `skills_list` lists available skills and `load_skill` (alias `Skill`) loads a skill body and files. Skills are not tools themselves but inject instructions into the run.

`agents_get` shows one agent's stored grants with `exposure`, `gate`, `source`, `state`, and verification issues.

## Deferred tools

Every tool defaults to `direct` exposure. A tool marked `deferred` — or deferred by an agent `exposure` override, a pack `exposure` override, or a mode's exposure/preload settings — is removed from the wire tool list until `load_tools` loads it for the current run. While deferred tools are pending, the run prompt carries a summary with count and per-source breakdown, and `load_tools` is appended to the tool list. MCP tools are deferred by default; `browser_login` is explicitly direct.

## Tool contracts

Tool descriptions and schemas are the model's contract. Harnesys enforces structural rules at definition time (`tool()` requires a name and description and makes plain root object schemas reject unknown keys), validates inputs with Ajv (draft-07 and 2020-12), formats validation errors with paths and hints, clips large outputs to a spill file, and treats thrown errors versus skipped calls distinctly. The contract guidelines, confirmation patterns, naming rules and result handling are on [Tool contracts](/tools/contracts/).

## Tool safety

Safety is layered, not a single prompt:

- **Permissions** — policy keys `tool:<toolName>` and `tool:<toolName>:<action>` with `allow`/`ask`/`deny`; derived defaults allow read/pure tools and ask for everything else. See [Permission gates](/tools/permissions/).
- **Hard gates** — file access rules and path blocklists, shell floor/blocklist/allowlist and SSH host rules, source attach approval, sandbox restrictions, mode and workflow step tool policies. These run before or alongside policy and cannot be lifted by `allow`.
- **Approvals** — `ask` gates park the run and create approval cards (tool, shell, file access, spend, memory, question, agent change) with scoped decisions (`once`, `run`, `always`) that can persist rules.
- **Hooks and content guard** — lifecycle hooks can block, ask or rewrite tool I/O; the content guard can screen tool results on the skill or tool-output seam.
- **Output handling** — secret redaction in failures and optionally in all outputs, binary/blocked path protections, output clipping with spill files, and poll guards against repeated polling.

Related pages: [Permission gates](/tools/permissions/), [Deferred tools](/tools/deferred/), [Tool contracts](/tools/contracts/), [Tool packs](/tools/packs/), [Custom and add-on tools](/tools/custom/), [Tool reference](/tools/reference/).
