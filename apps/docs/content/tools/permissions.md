---
title: "Permission gates"
order: 1
description: "Allow, ask and deny policies, scopes, durable rules, approval cards and where each layer is enforced."
---

# Permission gates

Harnesys has several independent safety layers around a tool call. Some decide whether a tool is available at all (packs, allowlists, modes, sandbox); others decide whether a particular call may run. This page covers the policy keys, the `allow` / `ask` / `deny` semantics, session scopes, durable permission rules, approval cards and the concrete enforcement points in the runtime.

## Allow, ask, deny

Every gate in a permission map is one of three values:

- **`allow`** — the call proceeds without a policy prompt. It does not lift hard gates: a tool `gate` returning `deny`, a file/shell rule denial, sandbox restrictions, mode exclusions or the agent allowlist still apply. A tool `gate` returning `allow` skips only the derived default `ask`; an explicit `tool:<name>` or `tool:<name>:<action>` `ask` policy still prompts.
- **`ask`** — the call parks and requires user approval before it runs. On approval the tool executes and the approval note is prepended to the tool result (`approved by user: ...`); on rejection the tool is skipped (`skipped: true`, `isError: false`, text `denied by user` plus any note).
- **`deny`** — the call is blocked with the error `permission denied: <policy key>` and emits `PermissionDenied`.

Permission maps are keyed only by tool policy keys:

| Key | Applies to |
| --- | --- |
| `tool:<toolName>` | Every call of that tool |
| `tool:<toolName>:<action>` | Calls whose flat `action` parameter equals `<action>` |

The action key always beats the tool key in both directions. `tool:probe:read` with `tool:probe: deny` allows `read` and denies every other action; `tool:probe:write: deny` with `tool:probe: allow` denies `write`. Action keys exist for two kinds of tools: static action tools with a flat `properties.action.enum` (for example `terminal`, `plan`, `sources`, `skills`, `mcp`, `dashboard_widget`, `pin`, `memory_write`, `automation`, `automation_lifecycle`) and dynamic action tools with a flat free-form string `action` (for example `automation_action`, whose actions come from add-on kinds such as `status`, `rotate_secret`). `validateToolPolicyMap` rejects any other key shape, non-`allow|ask|deny` values, and legacy operation keys (`fs.read`, `fs.write`, `process`, `network`, `mcp`, `agents`, `mcp_manage`); operation metadata remains technical.

When no explicit policy matches, the runtime derives a default gate from tool metadata in `defaultGateForTool` (`packages/harnesys/src/application/permissions.ts`):

1. If the tool exposes `operations` (or `operationsFor(input)`), every operation must belong to `fs.read` or `read` for `allow`; any other or any mix of operations yields `ask`.
2. Otherwise the resolved side effect (`sideEffectFor(input)` or `sideEffect`) decides: `pure` and `read` yield `allow`; `write`, `destructive`, `financial`, `communication`, `credentialed` yield `ask`; missing metadata yields `allow`.

All built-in pack tools declare `operations` or a `sideEffect` (with `sideEffectFor` for action-merged tools), so their defaults follow the table above; only unannotated host/add-on tools retain the missing-metadata `allow` fallback.

A blanket `tool:automation: allow` (or `tool:automation:delete: allow`) overrides the derived `ask` gate for destructive actions such as `automation` action `delete`; the tool still requires `confirm: true`, but no approval prompt is shown. Keep `tool:automation:delete` at `ask` (or leave the action key unset) when deletions need owner confirmation.

Explicit policy maps are merged per key with priority `call > session > runtime` (`resolvePermissions`), dropping non-tool keys. Child/delegate maps are stricter than the parent: `childPermissions` and `intersectPermissions` combine maps by taking the more severe gate (`allow < ask < deny`), and a spawn grant can never loosen a parent `ask` or `deny`. Hook conventions map to representative tool keys: `command` → `tool:shell`, `http` → `tool:fetch`, `mcp_tool` → `tool:mcp`, `agent` → `tool:agents_spawn`.

The **Tools** tab of an agent editor (`Capabilities → Tools`) shows a three-way **Allow / Ask / Deny** selector per tool and per static action; unset values display a `default` chip. For dynamic action tools the pane lists explicit `tool:<name>:<action>` entries and lets you add an action name, stored with gate `ask`. The **Access → Tool guards** pane edits the agent's ordered tool/path guard rules (`guards`), with Block/Allow, examples, reordering and a live denial-message preview; tool/path globs apply before the tool gate and policy. Policy changes from agents go through `agents_create`, `agents_manage` action `update`, or `agent_change_set`; a permissions change on a top-level agent asks for user approval even when the tool policy allows it.

## Auto mode classifier

Auto mode adds a classifier between an ask gate and the person. It is off by default and configured in **Settings → Agent setup → Auto mode** (`autoMode` on the organization settings: `enabled`, `modelId`, `prompt`). An agent may override the organization per field in its **Auto mode** pane (`config.autoModeJson`: optional `enabled`, `modelId`, `prompt`); omitted fields inherit, and an empty `modelId` or `prompt` inherits the organization value.

- **Models.** `modelId` may pin a `decision` or `chat` model. Automatic selection prefers the first usable decision model of an enabled provider, then the organization default chat model, then any chat model. Chat models are called with reasoning disabled (`effort: none`) unless the model metadata marks reasoning as mandatory.
- **Prompt.** Empty organization prompt uses the built-in policy; a non-empty organization prompt replaces it; a non-empty agent prompt replaces the organization prompt. The verdict contract (`allow` / `ask` / `deny`) and criteria stay fixed.
- **Verdicts.** `allow` runs the call with the approval note `approved by auto mode` (once for that call, no durable or run grant); `deny` blocks it with `blocked by auto mode: <reason>` and records a denial; `ask` falls through to the normal approval card. Classifier errors, timeouts, a missing model, missing secrets, or a pinned model that is disabled or not `decision`/`chat` fail closed to `ask`.
- **Order and limits.** Durable rules and explicit `deny` policies still win before the classifier; `PermissionRequest` hooks run first and can still block. Auto mode only sees asks that reach `applyPermissionGate` (tool policy and tool gate asks); hook-originated asks stay manual. Spawned children inherit the parent's classifier port.
- **Spend.** Each classification is a model call recorded in the usage ledger with purpose `tool.auto_mode` and kind `decision` or `chat`, and respects the model concurrency gate.

## Operation categories

Operations are technical metadata on a tool definition, not policy keys. They express what a call touches and feed catalog rows, MCP detection (`operations` includes `mcp`) and default-gate derivation. The metadata vocabulary includes:

| Operation | Meaning |
| --- | --- |
| `fs.read` | Read files |
| `fs.write` | Write files |
| `process` | Run shell/terminal processes |
| `network` | Fetch pages, call APIs, browser |
| `mcp` | Tool from an MCP server |
| `mcp_manage` | Manage MCP servers |
| `agents` | Create or change agents |
| `read` | Generic read-only tool |
| `write` | Generic editing/admin tool |

Operation metadata drives catalog rows, MCP detection and default gates; it is not a policy key. Durable `op` rules store tool policy keys (`tool:<name>` or `tool:<name>:<action>`). `operationLabel` in `apps/webui/src/features/manage-agent/model/operation-labels.ts` parses those keys into a human title and description; legacy operation-key rows render as raw monospace keys. Tools that merge several actions declare `operations` as the union of every action and `operationsFor(input)` for the per-call set, plus `sideEffect` as the maximum and `sideEffectFor(input)` for the per-call value. For example `terminal` is write for `spawn`/`write`/`kill` and read for `read`/`list`; `skills` is read for `list`/`get`/`history`/`search` and write for `create`/`update`/`propose_update`/`delete`/`install`; `sources` is read for `list` and write for `attach`/`attach_git`/`update`; `agents_spawn` is read only for `history`.

## Session scopes

When a permission prompt is approved, the decision carries a scope:

| Scope | Effect |
| --- | --- |
| `once` | Only this call executes. The approval is recorded in the node checkpoint so a resumed call does not re-ask. |
| `run` | The operation (or file request) is granted for the rest of the current run. Stored in run state as a run operation grant keyed by the policy key or `file:<action>:<path>`. |
| `always` | A durable rule is written to the organization (see below). |

An approval for a tool policy key with `always` records an `op` permission rule with the key as pattern (`tool:<name>` or `tool:<name>:<action>`); file approvals record file access rules or upgrade a shared source's level from `read` to `edit`; shell approvals record `shell-cmd` allow patterns; `block_path` records a deny file rule for that path and action. A resumed decision matches only its interrupt id (`perm/<nodeExecutionId>/<index>`) and call index; a stale or mismatched payload re-asks. Approval decisions expire after `APPROVAL_DECISION_TTL_MS` (10 minutes); the inbox UI shows a stale warning for pending tool/spend approvals older than one hour.

Sandboxed child runs cannot ask interactively: `ask_user`, waits, permission asks and hook asks return a sandbox-denial error instead of parking (`denied in subagent context: <tool> requires permission, no interactive user here; parent must provide, pre-approve, or do it itself`). A sandbox resume schema exposes `{ approved, scope }`; the parent's decision can persist a rule the child inherits. Some state-writing calls are also denied in a sandbox shared-state context (`denied in subagent context: <tool> writes state shared with the parent thread or project; the parent must do it itself`).

## Permission rules

Durable rules live in the organization's permission-rule store and are read by the host at run start. The contracts in `packages/contracts/src/permission-rules.ts` define:

| Rule kind | Pattern | Used by |
| --- | --- | --- |
| `fs-path` | Absolute path glob (`/Users/me/Projects/**`); must start with `/` | File access gates |
| `shell-cmd` | Command glob/normalized command pattern | Shell allow/block patterns |
| `op` | Operation/tool key approved `always` (for example `tool:write_file`) | Durable operation grant (`permissionGrants.granted`) |
| `ssh-host` | Host name exact match | SSH target approval |
| `net-host` | Hostname, `*.example.com`, IP, or `*` | Harnesys-mediated network (`fetch`, `web_search`, browser) |

Rules are scoped to an organization, optionally to one `agentId` (`null` means all agents in the org) and optionally to one `hostId` (`null` means any host). `effect` is `allow` or `deny`. The REST controller is `GET/POST/DELETE /api/orgs/:orgId/permission-rules`; create accepts `agentId`, `hostId`, `kind` (`fs-path`, `shell-cmd`, or `net-host`), `pattern`, optional `action` (`read` or `edit` for file rules; omitted defaults to `read`), and `effect`. Shell allow rules go through `shellRulePatternsOf`: patterns are trimmed/normalized, empty patterns are rejected, and any pattern (or segment of it) matching the shell floor is rejected with `rule pattern blocked by shell floor (<pattern>)`. With `commandScope: "segments"` a chain also expands to one `<program> *` allow rule per distinct program, each checked against the floor.

In the project UI, open an agent editor and go to **Access → Rules**. The pane has two sections:

- **Always allowed without asking** — `op` rules for this agent with a **Revoke** action. Its description states these run without a prompt regardless of the mode's Ask setting.
- **File paths and shell commands** — file rule rows grouped by host/pattern with read and edit columns showing allow (check), deny (ban) or not configured (`–`), plus shell rule rows. **Add rule** opens a dialog with **Kind** (`File path` / `Shell command`), a pattern field (placeholder `/absolute/path/**` or `git status`), **Action** (`Read` / `Edit`) for file paths, **Scope** (`This agent` / `All agents in org`), and **Effect** (`Allow` / `Deny`). A file path that does not start with `/` is rejected in the preview with `File path rules must be absolute: start the pattern with "/" (for example /Users/me/Projects/**)`. Org-wide rules are marked `org`.

Durable rules constrain capabilities; they never grant a pack. Shell rule patterns replace the shell pack's `allowlist`/`blocklist` spec values at run time while keeping `timeout`. Agents without the `shell` pack are unchanged. File rules are `fs-path` rows in the same store: the `/file-rules` endpoints (`GET/POST/DELETE /api/orgs/:orgId/file-rules`) expose the same rows as a file-rule view (`pathPattern` maps to `pattern`, `action` is required on create and is always `read` or `edit` on read, `effect` and nullable `agentId`/`hostId` are shared). Both create paths reject relative patterns with the same absolute-path message, and both list the same rows; approval-driven file rules are written through the file-rules port. The effective file policy (`resolveFileAccess`) combines these declared rules with derived rules for the run workspace, shared sources (read or edit level), and the thread directory (attachments and tool-outputs are read-only; `.runtime` is denied). Precedence: any matching `deny` wins; a sensitive read requires a user allow; paths inside the primary directory are allowed unless the primary directory is read-only for the run; matching allow rules (including an edit allow that makes a path readable) allow; edits outside all allowed roots are denied with an explanatory message; everything else asks.

```mermaid
flowchart TD
  A["File tool call: read or edit a canonical path"] --> B{"Matching deny file rule?"}
  B -->|"yes"| Deny1["Deny: denied by file rule pattern"]
  B -->|"no"| C{"Sensitive read without a user allow rule?"}
  C -->|"yes"| Ask1["Ask via a file_access approval"]
  C -->|"no"| D{"Inside the primary directory and it is not read-only?"}
  D -->|"yes"| Allow1["Allow"]
  D -->|"no"| E{"Matching allow rule or read allowed by an edit allow?"}
  E -->|"yes"| Allow2["Allow"]
  E -->|"no"| F{"Inside a read-only primary directory?"}
  F -->|"yes"| Ask2["Ask"]
  F -->|"no"| G{"Edit outside all allowed roots?"}
  G -->|"yes"| Deny2["Deny: outside allowed roots"]
  G -->|"no"| Ask3["Ask"]
```

SSH host rules have allowlist semantics: a matching `deny` wins, a matching `allow` approves, and presence of any `ssh-host` allow rule makes unknown hosts ask; with no `ssh-host` rules an SSH host is unrestricted and governed by the `process` tool policy.

Network host rules (`net-host`) use the same allowlist shape for Harnesys-mediated tools. A matching `deny` wins; a matching `allow` lets `fetch` / `web_search` / browser proceed (and skips the derived `network` ask); any allow rule, or OS sandbox `network` `deny`, makes unknown hosts ask. Always allow this host on the network approval card writes an agent-scoped allow rule. Subprocess sockets (shell `curl`) are not filtered by `net-host`; OS sandbox Network: Blocked stops those.

## Approval cards

A parked permission gate becomes an approval card in the inbox (`/api/orgs/:orgId/approvals`). Approval kinds are `tool`, `file_access`, `agent_change`, `spend`, `memory` and `question`. The card's title, body and buttons depend on the kind:

- **Tool** (non-shell) — title `Use <toolName>` or the question; shows the tool name and input preview (bounded to 240 characters, `…` when truncated). Buttons from approval options: **Approve**, **Once**, **This run**, **Deny**, plus a note field and **Stop run**.
- **Shell** — detected when a `tool` approval's tool is `shell`; title `Run a shell command`, kind label `Shell`, shows the command with per-segment verdict colors parsed from the approval preview. Buttons: **Deny**, **Allow once**, **Allow this run**, and **Always allow**. `Always allow` records an agent-scoped `shell-cmd` rule using the default scope for the command: for a single command, any `<program>` command (`<program> *`); for a multi-segment chain, these commands always (one `<program> *` rule per distinct program). `Always allow` is disabled when the command preview is truncated.
- **File access** — title `<agent> requests read/edit access`; shows action, `Host`/`Container`, host name and canonical path. The **Remember this choice** panel lets you pick a path scope (this exact file or everything in folder; directory tools default to the folder, `read_file` defaults to the folder, other tools to the exact file), optionally **Also block this path for future runs**, with buttons **Deny**, **Allow once**, **Allow this run**, and **Always allow this file/folder**.
- **Agent change** — title describes the requested setup change or thread move; shows the reason, field-by-field changes and expiry time; buttons **Approve** and **Deny** only (`agent_change` rejects `close` and `approve_once`). The decision applies the change through the approval-apply registry; the run is not resumed in place.
- **Spend** — shows budget used/limit and a field to extend by a number of steps, tokens or minutes; buttons **Approve +N**, **Close now** and **Deny**.
- **Generic** — memory, question and other tool cards show the question, note and standard decision buttons.

`decide` accepts `{ decision, surface, note?, rule?, scope?, extend? }`; decisions are idempotent and race-safe (only the first winning decision applies, later ones return `winner: false`). `block_path` is only offered on file approvals and records a deny file rule. Approval targets resolve from the run's agent owner/approval chain; the web UI supports the `web` surface.

## Enforcement points

```mermaid
flowchart TD
  A["Tool call from the model"] --> B{"Tool available and input schema valid?"}
  B -->|"no"| U["Unavailable tool or validation error"]
  B -->|"yes"| G{"Agent guard rules"}
  G -->|"deny"| DenyG["Blocked by guard rule"]
  G -->|"not set or allow"| C{"Tool gate"}
  C -->|"deny"| Deny1["Blocked with the gate reason"]
  C -->|"ask"| GateAsk["Permission gate"]
  C -->|"not set or allow"| Policy{"Permission policy: action key, then tool key, then derived default"}
  Policy -->|"deny"| Deny2["Blocked: permission denied key"]
  Policy -->|"ask"| GateAsk
  Policy -->|"allow, or derived ask skipped by gate allow"| Hooks["PreToolUse hook"]
  GateAsk --> Grants{"Checkpoint, run or durable grant?"}
  Grants -->|"yes"| Hooks
  Grants -->|"no"| PermHook{"PermissionRequest hook blocks?"}
  PermHook -->|"yes"| Deny3["Blocked by hook"]
  PermHook -->|"no"| Auto{"Auto mode verdict"}
  Auto -->|"allow"| Hooks
  Auto -->|"deny"| Deny4["Blocked by auto mode"]
  Auto -->|"ask, off or error"| Park["Park run for approval card"]
  Park -->|"approve"| Hooks
  Park -->|"reject"| Skip["Skip call: denied by user"]
  Hooks -->|"block"| Deny5["Blocked by hook"]
  Hooks -->|"allow or rewrite input"| Execute["Execute tool"]
  Execute --> Post["PostToolUse hook, poll guard and content guard"]
```

| Layer | Where it runs | What it can do |
| --- | --- | --- |
| Capability resolution | `resolveCapabilitySet` | Drops tools from disabled/ungranted/misconfigured packs, pack `disabledTools`, agent `disallowedTools`, modes, sandbox and workflow step policy (`WORKFLOW_STEP_TOOL_POLICY` removes the `workflows` pack, `ask_user`, `map`, `wait` from workflow agent steps) |
| Agent guard rules | `runToolGuards` in `runSingleToolCall`, before the tool gate and policy | Declarative per-agent `guards`: first match by tool name/glob and path glob; `deny` blocks with `blocked by guard "<id or tool>": ...`; `allow` only lifts guard denials and never overrides policy or hard gates |
| Tool `gate` | `runSingleToolCall` before policy | `deny` blocks with its reason; `ask` creates a gate approval (with file subject); `allow` passes the gate and skips only a derived default policy `ask` |
| Permission policy | `effectiveToolPolicyGate` | `deny` blocks with `permission denied: <key>` and emits `PermissionDenied`; `ask` parks; `allow` proceeds |
| Permission rules (durable) | `applyPermissionGate` via `permissionGrants.granted` | Pre-approves matching operations without prompting; file rules shape the file gate; shell rules become shell allow/block patterns; SSH host rules gate remote targets |
| File access gate | `fileAccessGate` / `fileAccessGateAll` on file tools, `lsp`, `attach_file` | Decides `allow`/`ask` per canonical path; batch file calls abort before executing when any path is denied |
| Path blocklist | File tools, glob/grep/list filtering | `read_file` blocks the hard VCS/build blocklist; other file tools reject `DEFAULT_PATH_BLOCKLIST` (sensitive secret paths plus VCS/build directories) and scan tools filter them; sensitive text reads ask for approval and return masked values |
| Shell gate | `shell` call gate, `shell_check` preview | Shell floor and blocklist deny (matching operator-split segments, argv suffixes and nested payloads); dynamic/nested commands ask; allowlist can allow; redirects outside the workdir ask |
| `sources` gate | `sources` action `attach`/`attach_git` | Forces an ask for folder path or destination (if missing) before connecting/cloning |
| `browser_login` gate | tool definition | Always asks before logging in with a website credential |
| Hooks | `PreToolUse`, `PermissionRequest`, `PostToolUse`, `PostToolUseFailure`, `PermissionDenied`, `PostToolBatch` | Can return `deny`/`ask`/block/rewrite; hook asks park as permission interrupts |
| Approvals | Inbox decision endpoint | Applies scoped grants, persists rules, resumes or cancels the run |
| Sandbox | `runSingleToolCall`, pack spawn | Turns asks into denials (`no interactive user here`), denies shared-state writes and removes interactive tools |
| Poll guard / content guard | Post-execution | Denies repeated unchanged polling; screens tool output through the content guard seam |
