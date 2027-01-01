---
title: "Permission matrix"
order: 2
description: "Tool policy keys, default gates, mode permission merging, durable rules, approval decisions, and add-on permission IDs with risks and scopes."
---

# Permission matrix

Harnesys has three independent permission systems: **tool policy gates** (`allow` / `ask` / `deny` per `tool:*` key), **durable and derived resource rules** (file paths, shell commands, SSH hosts, operation grants), and **add-on / plugin grants** declared in manifests. A policy `allow` never bypasses a hard gate, file/shell rule, sandbox, mode restriction, or allowlist. Full gate semantics, UI labels, approval cards, and file-access evaluation are in [Permission gates](/tools/permissions/) and [Access and file rules](/agents/access/); this page is the lookup table.

## Operations

Operations are metadata on tools and approval grants, not policy keys.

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

Tool side effects (`SideEffect`) are `pure`, `read`, `write`, `destructive`, `financial`, `communication`, `credentialed`; `write`, `destructive`, `financial`, and `communication` are the mutating set. `operationsFor(input)` / `sideEffectFor(input)` refine a tool call when a tool merges actions.

## Modes

There are two distinct "mode" concepts:

**Permission map (agent / mode preset / spawn).** A map from tool policy keys to gates:

| Key shape | Applies to |
| --- | --- |
| `tool:<toolName>` | Every call of that tool |
| `tool:<toolName>:<action>` | Calls whose flat `action` argument equals `<action>` |

Values are `allow`, `ask`, or `deny`. Only these key shapes are accepted; legacy operation keys such as `fs.read`, `fs.write`, `process`, `network`, `mcp`, `agents`, `mcp_manage` are rejected by `validateToolPolicyMap` and mode validation (`tool:<toolName>` or `tool:<toolName>:<action>` required).

Resolution order for a tool call:

1. **Explicit action policy** (`tool:<name>:<action>`) from `call > session > runtime` maps.
2. **Explicit tool policy** (`tool:<name>`) from the same merged map.
3. **Derived default gate** (`defaultGateForTool`): if the tool exposes non-empty `operations`/`operationsFor(input)`, `allow` only when every operation is `fs.read` or `read`, otherwise `ask`. If no operations are declared, side effect `pure`/`read`/missing yields `allow`; `write`, `destructive`, `financial`, `communication`, `credentialed` yield `ask`. Built-in pack tools all declare metadata. An explicit `deny` is never overridden, and a tool gate `allow` skips only a derived `ask`, never an explicit tool/action `ask`.

Stored maps merge with priority `call > session > runtime`; child/delegate maps are intersected with the parent by taking the more severe gate (`allow < ask < deny`), and a spawn grant can never loosen a parent `ask` or `deny`. A mode's `permissions` map is intersected with the agent's permission map (`mergeModePermissions`), so a mode can tighten but never loosen gates. Mode presets (`ModePresetPublic`) also carry `tools` (max 128), `disabledTools` (max 64), `packs`, `skills` (max 32), and tool `exposure` (`direct` / `deferred`); mode ids match `^[a-z0-9][a-z0-9_-]*$` (max 48), with `default` reserved. Mode presets are org-scoped; agents also have local modes.

**Scheduled / plugin permission mode enum.** The engine constant `PERMISSION_MODES` lists `ask`, `auto`, `dont_ask`, `bypass` for schedule/plugin metadata; these labels describe an interaction style rather than a gate value and do not replace the `allow`/`ask`/`deny` tool policy map.

## Rules

Durable rules live in the organization's permission-rule store (read at run start). `PermissionRulePublic` fields: `id`, `orgId`, `agentId` (null = all agents), `hostId` (null = any host), `kind`, `pattern`, `action` (`read`/`edit` for file rules, null otherwise), `effect` (`allow`/`deny`), `decidedBy`, `createdAt`.

| Kind | Pattern validation | Used by |
| --- | --- | --- |
| `fs-path` | Must start with `/`; otherwise `File path rules must be absolute: start with the pattern "/" (for example /Users/me/Projects/**)` | File access gates |
| `shell-cmd` | Trimmed/normalized command pattern; shell-floor patterns rejected | Shell allow/deny patterns |
| `op` | Tool policy key approved with `always` (e.g. `tool:write_file`) | Durable operation grants (`permissionGrants.granted`) |
| `ssh-host` | Host name exact match | SSH target approval; allowlist semantics (a matching deny wins; any allow rule makes unknown hosts ask) |
| `net-host` | Hostname, `*.example.com`, IP, or `*` | Harnesys `fetch` / `web_search` / browser destinations; same allowlist semantics, plus OS sandbox `network` `deny` forces ask for unknown hosts |

REST surface: `GET/POST/DELETE /api/orgs/:orgId/permission-rules` (`CreatePermissionRuleBody` accepts `kind` `fs-path`, `shell-cmd`, or `net-host`, optional `agentId`, `hostId`, `action`, `effect`; an omitted `fs-path` action defaults to `read`, and responses expose `read`/`edit` for every `fs-path` row); file rules are the same rows viewed through `GET/POST/DELETE /api/orgs/:orgId/file-rules` (`pathPattern` maps to `pattern`, `action` is required on create and non-null on read, and relative patterns are rejected by the same absolute-path validation); operation grants through the permission-grants endpoints. Shell allow rules reject any pattern or segment matching the shell floor (`rule pattern blocked by shell floor (<pattern>)`). Current floor patterns:

```text
rm -rf /*              rm -rf ~*                mkfs*
dd *of=/dev/*          :(){ :|:& };:           chmod -R 777 /*
*~/.ssh/*              curl *| sh               wget *| sh
sudo rm -rf /*         mkswap *                 shutdown*
reboot*                poweroff*                halt*
```

With `commandScope: "segments"`, a chained command also expands to one `<program> *` allow rule per distinct program, each checked against the floor.

File rules precedence (summary of `resolveFileAccess`): any matching `deny` wins (`denied by file rule <pattern>`); sensitive reads (`.env`, SSH keys, cloud credentials) ask unless a user allow rule covers them, and sensitive writes are denied; the run's primary working directory is allowed unless read-only; matching allow rules (an edit allow also allows read) allow; edits outside allowed roots are denied; remaining reads ask. Derived boundary rules add the run root, shared sources at their level, and the thread directory (`attachments/**` and `tool-outputs/**` read-only, `.runtime/**` denied). See [Access and file rules](/agents/access/) for the full matrix and denial messages.

## Guard rules

Guard rules are declarative per-agent allow/deny rules over tool names and file-path globs, stored in the agent's `guards` field (agent config `guardsJson`, default `[]`). They are configured at agent level in the project UI (agent editor → **Access → Tool guards**) or with `agents_create` / `agents_manage` action `update` (`agents_get` returns them); the platform supplies no coding-specific defaults.

| Field | Meaning |
| --- | --- |
| `id?` | Stable rule id used in denial messages and diagnostics; must be unique in the agent's rule list |
| `tool` | Tool name or glob: exact name, `edit_*`, `*` |
| `path?` | Glob over the canonically resolved path (symlinks are followed); relative patterns resolve from the agent's working directory; omit to match the tool itself regardless of paths |
| `decision` | `allow` or `deny` |
| `reason?` | Human-readable explanation appended to the denial message |

Matching and order:

- Rules are evaluated top to bottom before the tool's own gate, file-access rules and permission policy; the first matching rule wins for each call path. This lets a narrow `allow` exception precede a broad `deny` (and the reverse order denies).
- A rule with `path` applies to every path argument of a call (for example both `from` and `to` of `move_file` and every entry of a batch) and never matches tools without path arguments. A rule without `path` matches the tool name or glob.
- No match falls through to the normal pipeline. An `allow` match only lifts guard denials: it never grants anything beyond normal permissions and never overrides a permission `deny`, file-access denial, sandbox or other hard gate. `deny` always blocks.
- A `deny` result is a tool error (`isError: true`) recorded in the denied-call journal with the text `blocked by guard "<id or tool>": "<tool>" <path?> matches "<pattern>" — <reason>` (the path part is omitted for tool-only rules; the reason tail is omitted when `reason` is empty).
- Rules apply to all tools with path extraction (file tools including batch and move targets, `lsp`, `remote_copy`, and similar) and to tools without paths by tool name. Shell commands are not path-gated by guard rules; terminal guard rules are a separate concern.
- Validation rejects an empty `tool`, invalid globs (for example an unclosed character class), `decision` outside `allow|deny`, duplicate `id`s, `..` path segments and more than 100 rules, naming the exact field (for example `guards[0].path is not a valid glob: unclosed character class`).

## Auto mode

Auto mode (`autoMode` on `OrgSettings` with fields `enabled`, `modelId`, `prompt`; agent override in `config.autoModeJson` with optional `enabled`, `modelId`, `prompt`) is an optional classifier in front of ask gates. It never overrides an explicit `deny`, file/shell boundary, mode restriction, allowlist, hard path blocklist, or `PermissionRequest` hook block. Verdicts: `allow` runs the call once with approval note `approved by auto mode`; `deny` returns `blocked by auto mode: <reason>` and records a denial; `ask` (also errors, timeouts, missing model/secret, disabled or non-`decision`/`chat` pinned model) falls through to the normal approval card. Hook-originated asks stay manual. The classifier call is recorded as usage purpose `tool.auto_mode` with kind `decision` or `chat`.

## Approvals

When a call requires approval, the run parks and creates an approval record. Contract (`packages/contracts/src/approvals.ts`):

| Field / enum | Values |
| --- | --- |
| `kind` | `tool`, `spend`, `memory`, `question`, `file_access`, `agent_change` |
| `options` | `approve`, `approve_once`, `deny`, `block_path`, `close` |
| `status` | `pending`, `approved`, `denied`, `cancelled`, `superseded` |
| `surface` | `web`, `telegram`, `push`, `system` |
| `scope` (decision) | `once`, `run`, `always` |
| `runScoped` kinds | `tool`, `spend`, `memory`, `question`, `file_access` (not `agent_change`) |
| `APPROVAL_DECISION_TTL_MS` | 10 minutes (`600000`) |

Decision effects: `once` records the approval in the node checkpoint; `run` stores a run operation grant keyed by policy key or `file:<action>:<path>`; `always` writes a durable rule (`op` key pattern, file rule, shell `shell-cmd` rule, or file `deny` for `block_path`). Resumed decisions must match interrupt id and call index; stale or mismatched payloads re-ask. Sandboxed child runs cannot ask interactively: `ask_user`, waits, permission asks, and hook asks return errors (for example `permission denied: <policy key>` or `<tool> requires permission, no interactive user here; parent must provide, pre-approve, or do it itself`). Approval kinds, cards, budget extension, agent-change approval, and the inbox UI are detailed in [Permission gates](/tools/permissions/) and [Inbox](/desk/inbox/).

## Add-on permissions

Add-ons declare permissions in `addon.json` as `{ "id", "scope"?, "reason", "optional"? }`. Unknown ids fail manifest validation (`unknown permission id '<id>'`). When installed, the host shows a consent plan with risk, scope, reason, optional/baseline flags; grants are stored per add-on version/digest and intersected with org/host policy (`forbiddenPermissions`, `forbiddenHosts` narrow scopes and drop empty-host grants). Grants survive only for declared ids; a new version that expands permissions or scopes requires new consent (`AddonNeedsConsentException`, HTTP 409 `needs_consent`). A missing permission fails dispatch with `AddonPermissionDeniedException` (`permission_denied`, HTTP 403). An add-on declaring `activation: "resident"` without `lifecycle.resident` fails manifest validation (`activation 'resident' requires the 'lifecycle.resident' permission`).

**Baseline permissions** (always granted to an installed add-on, risk `low`):

| ID | Description |
| --- | --- |
| `config.read` | Read the add-on configuration |
| `log` | Write to the add-on log |
| `db` | Use the add-on database |
| `secrets.own` | Read the add-on's own secrets |
| `events.emit.own` | Emit events in the add-on namespace |
| `org.read` | Read organization settings such as the timezone |

**Optional / explicit permissions** (must be declared and granted):

| ID | Risk | Scope key | Description |
| --- | --- | --- | --- |
| `http.fetch` | medium | `hosts`, `allowHttp?` | Send HTTP requests; hosts are patterns (`*`, `*.example.com`, exact); `allowHttp: true` marks plain HTTP/private addresses as insecure |
| `accounts.use` | medium | `connections` | List/report bound accounts |
| `accounts.credentials` | high | `connections` | Read raw account credentials |
| `runs.dispatch` | medium | — | Dispatch agent runs |
| `runs.read` | low | — | List runs of conversation threads |
| `threads.create` | medium | — | Create conversation threads |
| `threads.compact` | high | — | Compact conversation thread history |
| `threads.read` | low | — | Read thread settings (e.g. responder mode) |
| `threads.write` | medium | — | Update thread settings |
| `agents.read` | low | — | List workspace agents |
| `bindings.write` | medium | — | Create/remove transport bindings |
| `usage.read` | low | — | Read token usage/cost summaries |
| `skills.read` | low | — | List organization skills |
| `events.subscribe` | low | `patterns` | Subscribe to events |
| `files.read` | medium | — | Read files in the organization workspace |
| `files.write` | high | — | Write files in the organization workspace |
| `files.locate` | low | — | Resolve thread/workspace roots |
| `bridge.inbound` | medium | — | Deliver inbound chat messages |
| `routes.public` | high | — | Expose public HTTP routes without org auth |
| `lifecycle.resident` | medium | — | Keep a resident process |
| `trigger` | medium | — | Run trigger instances and fire automation runs |
| `approvals.request` | medium | — | Open approval inbox items |
| `worker` | medium | — | Run background workers |
| `source` | medium | — | Serve as a knowledge-source backend |

Scope arrays (`hosts`, `connections`, `patterns`) are narrowed by forbidden hosts; a grant whose host list becomes empty is dropped.

**Plugin grants** are separate from add-on permissions. Plugins collect three boolean grant classes — `content`, `process`, `network` — set through `SetPluginGrantsBodySchema` (`classes`: array of `GrantClassSchema`). Plugin components report status `native`, `inert`, `blocked_by_grant`, or `dropped`; MCP servers declared by plugins may additionally require per-server approval (`POST .../plugins/.../approve-server` with `serverId`). See [Plugins](/integrations/plugins/).
