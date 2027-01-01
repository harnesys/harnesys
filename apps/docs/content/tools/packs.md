---
title: "Tool packs"
order: 2
description: "The built-in capability packs: their settings, skills, tools and defaults."
---

# Tool packs

A pack is a stamped unit of capability registered by the host. `definePack` (`packages/harnesys/src/domain/pack.ts`) requires a unique `name`, `version`, `description`, a `meta` catalog (`tools`, `skills`, `hasSettings`) and a `create(ctx)` function. `create` receives ports, the pack's `spec` settings, the run scope (`orgId`, `agentId`, `agentName?`, `hostId?`, `sourceIds`, `threadId`, `runId?`) and optional memory policy, and returns tools, embedded skills, instruction text and/or LLM notes. Packs may also be re-exported from add-ons (see [Custom and add-on tools](/tools/custom/)).

## Assigning packs

An agent's `packs` map assigns each pack one of:

- `true` — enabled with default settings.
- `false` or absent — disabled.
- `{ spec?, disabledTools?, exposure? }` — enabled with a settings object, a list of tool names to disable, and/or per-tool `direct`/`deferred` exposure overrides.
- `null` — disabled (accepted in stored configs; treated as off).

`spec` is validated against the pack's `specSchema` with Ajv; a failure is reported as `invalid pack configuration: ...` and the pack is treated as `misconfigured` rather than silently running. Pack values with unknown keys or wrong types are rejected by `packsShapeError` / `packValueIssues`. An unknown pack name reports `pack "x" is not available for this run`; a pack whose `create` threw without ports is excluded with a diagnostic.

When an agent has no explicit capability map at all, the legacy default grants are `core`, `files` and `shell`. An empty map with `capabilitiesExplicit: true` stays empty; without the marker, an all-off or empty map falls back to the defaults.

Packs are edited in the agent editor under **Capabilities → Tools**: each pack row has an enable switch, an expandable tool list, per-tool **Allow / Ask / Deny** selectors and **Deferred On / Deferred Off** toggles, pack settings under **Settings**, and status text for misconfigured packs. A disabled pack row is muted; `agents_create` action `subagent` cannot use the `agents` pack (nesting ban), and the workflow step tool policy removes the `workflows` pack and `ask_user`/`map`/`wait` from agent steps.

The tables below list the exact `meta.tools` and the defaults derived from each tool's `operations`/`sideEffect`. Read the per-category reference for parameters and behavior: [Files](/tools/reference/files/), [Shell](/tools/reference/shell/), [Web](/tools/reference/web/), [Core and control](/tools/reference/core/), [Integrations](/tools/reference/integrations/), [Knowledge and memory](/tools/reference/knowledge/), [Agents and threads](/tools/reference/agents/), [Work and automation](/tools/reference/work/), [Org and admin](/tools/reference/org/).

## Core

`name: "core"` — host-mandated loop tools. No settings, no skills. The host service `load_tools` is injected when `core` is enabled or when deferred tools exist; `load_skill`, `skills_list` and `Skill` are injected when skills are enabled. Core pack tools (`ask_user`, `map`, `wait`, `my_inbox`) are exempt from an agent's `tools` allowlist when `core` is on.

| Tool | Group | Side effect / default | Purpose |
| --- | --- | --- | --- |
| `ask_user` | core | read / allow; interactive | Ask the human a question (optional options and `multi`), parking the run until the reply. |
| `map` | control | read / allow; interactive | Queue a fan-out over a JSON array (max 32 items) for a `control:map` graph node. Workers are text-only model calls, no tools. |
| `wait` | control | read / allow; interactive | Park on a timer (`delayMs` 1 ms–7 days) or the deprecated `signal` wake key; refuses while background work is pending. |
| `my_inbox` | core | read / write / allow | Read the agent's inbox (`action: list`, limit 1–50, default 20, `includeRead`) or acknowledge personal ids (`action: acknowledge`). Its `read` operation makes it default-allow; the write side effect only records delivery/read timestamps. |

The pack also injects instructions on when to use `map`, `wait`, `ask_user` and `my_inbox`.

## Files

`name: "files"` — project file operations. Tools: `read_file`, `file_read_image`, `extract_file_text`, `write_file`, `edit_file`, `delete_file`, `move_file`, `list_dir`, `glob`, `grep`, plus `attach_file` when the host wires thread attachments and links. Settings:

| Spec field | Type | Default / meaning |
| --- | --- | --- |
| `root` | string | Empty inherits the project/thread workdir; non-empty overrides the root for this pack instance. |
| `blocklist` | string[] | One glob per pattern. Empty uses each tool's built-in default: `read_file` blocks only `HARD_PATH_BLOCKLIST` (VCS/build directories: `.git`, `.harnesys-mirror`, `.svn`, `.hg`, `node_modules`, `dist`), while write/edit/delete/move tools, `file_read_image`, `extract_file_text`, `attach_file`, `list_dir`, `glob` and `grep` use `DEFAULT_PATH_BLOCKLIST` (sensitive paths such as `.env*`, `.ssh/**`, `.gnupg/**`, `.aws/**`, keys, `.pem`, `.p12`, `.pfx`, `.npmrc`, `.netrc`, `.git-credentials`, `.kube/config`, `.docker/config.json` plus the hard-blocked directories). Sensitive text files read through `read_file` ask for approval and are masked; other file tools reject blocklisted paths, and `list_dir`/`glob`/`grep` filter them from results. |

Read tools (`read_file`, `file_read_image`, `extract_file_text`, `list_dir`, `glob`, `grep`, `attach_file`) have operations `fs.read` and default `allow`; `attach_file` has side effect `write` but operations `fs.read`, so its derived gate is still `allow`. Write tools have operations `fs.write` and default `ask`; `delete_file` is `destructive`. All are `direct`. File tools apply the file access gate and blocklist before execution.

## Shell

`name: "shell"` — thread shell, terminals, SSH. Tools: `shell`, `shell_check`, `terminal`, `hosts_list`, `port_forward`, `remote_copy` (the last three are present when the host provides the corresponding ports). Settings:

| Spec field | Type | Default / meaning |
| --- | --- | --- |
| `timeout` | number (1–600000) | Default blocking timeout in ms when a call omits `timeout_ms`; 120,000 (`DEFAULT_SHELL_TIMEOUT_MS`, also shown in the settings UI). Values clamp to 1..600,000. |
| `allowlist` | string[] | Command patterns that may pass the shell gate without approval. |
| `blocklist` | string[] | Deny patterns in addition to the built-in shell floor. |

Durable shell rules (`shell-cmd` permission rules) replace `allowlist`/`blocklist` at run time while keeping `timeout`. `shell` has operations `process`, group `core`, side effect `write`, default `ask`; its call gate runs the shell rule evaluator (floor, blocklist, dynamic/nested taint, allowlist, redirects outside roots, SSH host approval). `shell_check` (operations `read`) previews the verdict without running. `terminal` has `process`, `write`, default `ask`, with per-action side effects (`read`/`list` are read). `hosts_list` is read/`allow`; `port_forward` and `remote_copy` are `process`/`write`/`ask`. No skills; settings form covers `timeout`; command rules live in **Access → Rules**.

## Web

`name: "web"` ships `web_search`, `fetch`, and browser tools selected by engine availability: `browser`, `browser_close`, `browser_fetch` (only on one-shot engines: `obscura`, `lightpanda`), or in credentialed/hardened mode `browser_login` and `browser_credentials`. It ships the `browser` skill (delivered with the pack, independent of the agent skill allowlist).

Settings (`WebPackSpec`):

| Spec field | Type / enum | Meaning |
| --- | --- | --- |
| `provider` | `"duckduckgo" \| "searxng"` | Search provider; defaults to the org search setting, then `duckduckgo`. |
| `searxngUrl` | string | SearXNG base URL; empty falls back to `http://localhost:8888`. |
| `maxResults` | integer 1–20 | Search result cap; defaults to org setting (default 8). |
| `engine` | string | Browser engine id/version pin; unset follows the org default engine. |
| `allowPrivateNetwork` | boolean | Disables the SSRF guard for browser traffic. |
| `stealth` | boolean | Obscura-only stealth build. |
| `headed` | boolean | Visible browser window for logins/captchas (engines that support headed). |
| `browserLoginRefs` | string[] | Website credential ids granted to this agent; when non-empty with resolver, egress proxy and non-Windows platform, enables hardened mode (`browser_login`, `browser_credentials`, restricted browser command allowlist, egress proxy). |

Every web tool except `browser_credentials` declares operations `network`, which is not in the allow-default set (`fs.read`, `read`), so `web_search`, `fetch`, `browser`, `browser_close`, `browser_fetch` and `browser_login` all derive `ask` by default (`browser_close` asks even though its side effect is `read`). `browser_credentials` has no operations and side effect `read`, so it derives `allow`. `browser_login` has side effect `credentialed` and a forced `ask` gate. Durable `net-host` rules (Access → Rules) filter destinations: deny wins, allow skips the derived ask, and any allow (or OS sandbox `network` `deny`) puts unknown hosts into ask. Always allow this host on the approval card writes an allow rule. The org **Browser** page configures search defaults, engine allowlist/install/versions, default engine and website logins; agent **Capabilities → Tools → web → Settings** overrides search and browser options.

## Image

`name: "image"` — `image_generate`. Settings `provider` and `model` (both strings; empty means the org's first attached Image model). Side effect `write`, no operations, so it defaults `ask`. No skills. Settings form lists provider models of kind Image; pinned model not attached is shown in the Decision/Image settings UI context.

## LSP

`name: "lsp"` — `lsp` with actions `diagnostics`, `definition`, `references`, `hover`. No settings or skills. Operations `fs.read`, side effect `read`, default `allow`. Rooted at the run root; `line` and `character` are 0-based and required for definition/references/hover.

## MCP

`name: "mcp"` — `mcp` with actions `list`, `connect`, `check`, `toggle`, `remove`. No settings or skills. Operations `mcp_manage`, side effect `write`, default `ask`; per-action overrides `tool:mcp:<action>` can allow reads (`list`, `check` are read actions at runtime via `sideEffectFor`/`operationsFor`, though static `operations` is `mcp_manage`). Managing org MCP servers is separate from the MCP tools they expose (`mcp:<server>` source, `<serverId>__<tool>`, deferred by default). See [Integrations reference](/tools/reference/integrations/) and [MCP servers](/integrations/mcp/).

## Memory: knowledge-memory, pin-memory, semantic-memory

Three separate packs (`memoryCapabilities` in `packs/memory/index.ts`):

| Pack | Tools | Default gate | Settings | Notes |
| --- | --- | --- | --- | --- |
| `knowledge-memory` | `knowledge` (`search`, `read`), `knowledge_search`, `knowledge_read` | read / `allow` | `store: "knowledge"` (default), `topK` (number, default 5) | `knowledge` is the action form of the same search and read operations; the older tool names stay. Tools are exposed only when the run has at least one shared knowledge source (`scope.sourceIds.length > 0`); otherwise the pack contributes no tools/instructions. A subagent thread's shared sources are the parent's sources, each at the narrower of the parent and delegate levels, plus sources shared only with the delegate at the delegate's level (default edit). A delegate whose list is empty still receives the parent's sources. Injects setup instructions and an actionable error when the corpus is unconfigured/unindexed. |
| `pin-memory` | `pin` (`set`, `list`, `remove`) | write / `ask` (list is read at runtime) | `store: "kv-pin"` (default), `maxItems` (default 32) | Pins project into the model window as a `memory-pin` note bounded by the agent memory policy's `pinBudgetTokens`; instructions say pins hold durable workspace rules, not secrets or temporary details. |
| `semantic-memory` | `memory_read` (`search`, `get`, `list`), `memory_write` (`write`, `update`, `merge`, `delete`) | read / `allow`, write / `ask` | `store: "record-store"` (default), `autoProjectSession` (default false), `autoProjectLong` (default true) | Projects facts into the window as a `memory-semantic` note according to the agent memory policy; instructions describe stable facts, session vs long scope, and reading the injected index. |

Memory math, budgets and relevance knobs are configured in the agent **Memory** policy, not in the pack form (the form edits `topK`, `maxItems` and auto-project switches). Full tool details are on [Knowledge and memory tools](/tools/reference/knowledge/).

## Plan

`name: "plan"` — `plan` with actions `save`, `get`, `delete`, `item_update`. No settings or skills. Side effect `write` (get is `read` via `sideEffectFor`), default gate `ask` for writes; `plan` is declared for the thread's execution plan and injects an `active-plan` note with the ordered task list while pending work exists. Item statuses come from `PLAN_ITEM_STATUSES`; `itemId` accepts an exact id, unique 8+ char prefix, or order number; `save` preserves existing items' id/status/resultNote by id.

## Skills

`name: "skills"` — `skills` with actions `create`, `list`, `get`, `history`, `update`, `propose_update`, `delete`, `install`, `search`. No settings or skills. Static operations `network` and `fs.write`, side effect `write`; per-action metadata makes `list`/`get`/`history`/`search` read and `search`/`install`/`create`/`update`/`propose_update`/`delete` gate appropriately (default tool gate `ask`; `tool:skills:list` can be allowed). `list` returns compact entries across tiers (`personal`, `org`, `system`, `host`, `source`, `plugin`); `get` returns one skill's full text and supporting files with its version; `history` returns version summaries and all update proposal decisions (including rejected proposals and owner comments); `create` writes an org skill by default or a personal skill with `scope: "personal"` (visible only in runs started by that user); `update` edits an org skill and saves a new version (or updates a personal skill directly with `scope: "personal"`); `propose_update` drafts a reviewable update in Inbox without changing the skill (org only); `delete` refuses non-org tiers unless `scope: "personal"`; `install` clones a git repo; `search` queries skills.sh (min 2 chars). See [Org and admin tools](/tools/reference/org/) and [Skills](/skills/).

## Sources

`name: "sources"` — `sources` with actions `list`, `attach`, `attach_git`, `update`. No settings or skills. Operations `read`/`write`, side effect `write`; `list` is read/`allowed` at runtime, writes ask; `attach` and `attach_git` have a call gate that forces approval with either the folder path as a file-subject ask or a generic ask. Returns summaries without ids. Attaching a source does not grant any agent access; sharing is through `sharedSourcePaths`/`sourceLevels` or project rules.

## Content guard

`name: "content-guard"` — privileged administration of the organization content guard, mirroring **Settings → Content guard** for an agent. One action-based tool, `content_guard`:

| Action | Side effect / default | Purpose |
| --- | --- | --- |
| `status` | read / allow | Current policy (including scoped overrides), resolved Decision model, today spend, built-in checks (instructions, rules, criteria). |
| `update` | write / ask | Save the policy: pass a full `policy` or a partial `patch` merged over the current policy. Covers every settings field: enabled, mode, seams, modelId, threshold, scan limits, heuristics, tool scope, trusted paths, signal floors, onHit, rules, rubric, retention/release days, timeouts, cache, excerpt size, and `overrides` (agent/trigger/thread scopes with their partial patches). |
| `scan` | read / allow | Preview-scan text on the `tool_output` seam without writing a finding or changing files; optional `scope` selects a matching scoped override, otherwise the caller's agent/thread/trigger scope is used. |
| `trust_path` | write / ask | Add a trusted folder or URL prefix. |
| `findings` | read / allow | List findings and counts with optional `seam`, `findingAction`, `label`, `limit`. |
| `findings_clear` | destructive / ask | Delete all findings while keeping releases; requires `confirm: true`. |
| `finding_release` | write / ask | Release a quarantined finding; records `releasedBy: agent:<agentId>`. |
| `finding_revoke` | write / ask | Revoke the release attached to a finding. |
| `releases` | read / allow | List active releases. |
| `release_revoke` | write / ask | Revoke an active release by content hash. |

Default gate is `ask` for writes and destructive calls (per-action/tool permission overrides can allow them), `findings_clear` requires `confirm: true`, and the pack is opt-in: enable `content-guard` only on the agent or mode that needs to configure the guard, then disable it when done. The pack injects instructions to start with `status`, verify changes with `status`/`scan`, treat the tool as privileged, and load the system skill `content-guard` for the policy reference, recipes, guardrails and verification checklist. Host/main runtime only; fleet placement does not register these tools.

## Issues

`name: "issues"` — issue boards, dispatch, board automation. No settings or skills (the pack injects instructions pointing at the `issue-ops` skill when granted). Preferred unified tools (schema strips field descriptions, descriptions are action/fields cheat sheets pointing at the `issue-ops` skill): `issue` (`get`, `list`, `comment`, `verdict`), `issue_write` (`create`), `issue_edit` (`update`, `move`, `archive`, `unarchive`), `issue_dispatch` (`assign`, `escalate`, `nudge`, `redispatch`), `issue_links` (`dependency_add`, `dependency_remove`, `attachment_add`), `issue_board` (`list`, `source_list`, `flow_get`, `label_list`, `create`, `update`, `archive`, `delete`, `unit_set`, `status_add`, `status_update`, `status_remove`, `status_reorder`, `label_create`, `label_delete`), `issue_board_rules` (`rule_save`, `rule_delete`, `watchdog_set`; nested rule trigger/condition/action schemas are loose and validated by the host). Legacy tools remain available and equivalent but are marked deprecated in their descriptions: `issue_board_list`, `source_list`, `board`, `board_status`, `board_rule_save`, `board_rule_delete`, `board_flow_get`, `board_watchdog_set`, `issue_create`, `issue_move`, `issue_update`, `issue_assign`, `issue_escalate`, `issue_archive`, `issue_nudge`, `issue_redispatch`, `issue_get`, `issue_list`, `issue_comment`, `issue_verdict`, `issue_dependency`, `issue_attachment_add`, `label`.

`issue` derives `get`/`list` `allow` and writes `ask`; `issue_write`/`issue_edit`/`issue_links` writes derive `ask`; `issue_dispatch` `escalate` preview derives `allow`, its confirm and other actions `ask`; `issue_board` reads derive `allow`, writes `ask`, and `delete`/`status_remove`/`label_delete` are destructive (`ask`); `issue_board_rules` `rule_delete` is destructive (`ask`) and other writes `ask`. Per-action policy keys are `tool:<toolName>:<action>`. Legacy tools keep their previous side effects (`issue_board_list`/`source_list`/`board_flow_get`/`issue_get`/`issue_list` read; `board_rule_delete` destructive; `board`/`board_status`/`label` action-dependent; `issue_escalate` write only with `confirm`). Destructive and bulk actions still require explicit confirmation inside the arguments where noted (`issue_board` `delete`/`status_remove`/`label_delete`, `issue_board_rules` `rule_delete`, `issue_dispatch` action `escalate` fire/advance, or their legacy equivalents). Batch fields are supported widely (`issues`, `moves`, `updates`, `issueIds`, `comments`, `links`, `attachments`, `labels`/`labelIds`). See [Work and automation tools](/tools/reference/work/) and [Boards](/work/boards/).

## Automations

`name: "automations"` — trigger instances and platform event subscriptions. No settings or skills (the `automations` skill documents kind choice, config fields, gates and the compact `automation` tool reference `references/tool-reference.md` when granted). Tools: `automation` (unified flat action tool: `kind_list`, `list`, `get`, `create`, `update`, `invoke`, `set_enabled`, `archive`, `unarchive`, `delete`, `events`, `fires`, `script_runs`, `script_test`; its input schema keeps structure/enums but strips field descriptions and its description is an action/fields cheat sheet pointing at the skill), `automation_kind_list`, `automation_list`, `automation_get`, `automation_create` (single or `items` batch 1–20), `automation_update`, `automation_action`, `automation_lifecycle` (`set_enabled`, `archive`, `unarchive`, `delete` with `confirm: true`), `automation_logs` (`events`, `fires`, `script_runs`), `automation_script_test`. Both formats remain supported and forward to the same handlers; policy keys are `tool:automation:<action>` for the unified tool. The pack injects extensive instructions on target kinds (`current`, `new`, `existing`, `script`, `notify`, `workflow`), kind choice (`automation_kind_list` before create; event kinds for reactions, cron for sweeps, notify for zero-token), platform events, gates, scripts and `once: true`. Automation tools declare side effects: `automation_kind_list`, `automation_list`, `automation_get` and `automation_logs` are read/`allow`; `automation_create`, `automation_update`, `automation_action` and `automation_script_test` are write/`ask`; `automation_lifecycle` is destructive at maximum with `delete` destructive and `set_enabled`/`archive`/`unarchive` write, so every lifecycle action derives `ask`. `automation` is destructive at maximum with read actions deriving `allow`, writes `ask` and `delete` destructive; action `delete` requires `confirm: true` (keep `tool:automation:delete` at `ask`; a blanket `tool:automation: allow` skips the approval prompt); archive is the reversible alternative. `automation_action` has a free-form dynamic `action` so per-action policies can be added by name.

## Dashboards

`name: "dashboards"` — `dashboard` (`list`, `get`, `create`, `update`, `delete`), `dashboard_catalog_get`, `dashboard_template` (`list`, `get`), `dashboard_widget` (`create`, `update`, `validate`, `delete`, `move`, `test`). Ships skill `dashboards-widget-authoring` (a pointer to the `widget-creator` filesystem skill, which must also be granted for the full contract). No settings. Read tools are read/`allow` (`dashboard_catalog_get` pure, `dashboard_template` read); widget writes and dashboard mutations default `ask` via side-effect metadata (`dashboard` operations read/write with side effect write). Widgets created by an agent land as drafts for human approval.

## Feeds

`name: "feeds"` — `feed` with actions `list` (read) and `post` (write). No settings or skills. Action-dependent metadata: `list` has operation `read` (side effect read) and derives `allow`; `post` has operation `write` and derives `ask`. `post` publishes immutable `agent.post` entries with optional blocks (`markdown`, `status`, `fields`, `metrics`, `link`, `code`, `checklist`, `attachments`, `divider`), severity, tags, target shared feed ids and up to 10 inline/artifact attachments. See [Feeds](/automation/feeds/).

## Workflows

`name: "workflows"` — durable orchestrations. Tools: `workflow_def` (`list`, `get`, `create`, `update`, `validate`, `publish`, `archive`, `export`, `import`), `workflow_run`, `workflow_run_admin` (`status`, `events`, `pause`, `resume`, `stop`, `cancel`, `soft-stop`, `retry`, `step_retry`), `workflow_template` (`list`, `instantiate`). No settings; no pack skill (instructions point at the `workflow-authoring` skill, which must be granted). Tools are direct and use action-dependent side effects: `workflow_def` reads (`list`, `get`, `export`) and pure `validate` derive `allow`, while `create`/`update`/`publish`/`archive`/`import` derive `ask`; `workflow_run` is a write (`ask`); `workflow_run_admin` `status`/`events` derive `allow` and control/retry actions derive `ask`; `workflow_template` `list` derives `allow` and `instantiate` derives `ask`. Definition/run permissions, preflight confirmation and use-case checks also apply at call time, not as a pack gate. Workflow agent steps never receive this pack or `ask_user`/`map`/`wait` (`WORKFLOW_STEP_TOOL_POLICY`). See [Workflows](/automation/workflows/).

## Threads

`name: "threads"` — thread inspection and administration. Tools: `threads` (`list`, `tail`, `inbox`), `threads_history`, `threads_search`, `threads_wake`, `threads_manage` (`create`, `update`, `delete`), `threads_member` (`add`, `remove`). No settings or skills. Read tools (`threads`, `threads_history`, `threads_search`) default `allow`; mutating tools (`threads_wake`, `threads_manage`, `threads_member`) default `ask`; `threads_manage` side effect is `destructive` (delete). `threads_history` is a host run-context tool exempt from the allowlist on host runs; it is part of the threads pack when granted. See [Agents and threads](/tools/reference/agents/) and [Threads](/threads/).

## Agents

`name: "agents"` — agent catalog, delegation, self-administration, modes and workspace. Settings: `ownDelegatesOnly` (boolean, default false) limits `agents_manage` action `update` to delegates created by the calling agent (`delete` is always own-delegates-only). The pack form also has the **Self-administration** switch stored in the agent's config (`selfAdministrationEnabled`, default off), which allows `agent_change_set` self changes. No skills.

Tools: `tools_catalog`, `agents_list`, `agents_create` (`agent`, `subagent`), `agents_spawn` (`spawn`, `send`, `retry`, `history`, `stop`), `agents_run` (`status`, `send`, `stop`), `agents_handoff`, `agents_get`, `agent_change_set`, `agent_change_revert`, `agents_manage` (`update`, `delete`), `modes_list`, `modes` (`create`, `update`, `delete`, `switch`), `mode_presets` (`create`, `update`, `delete`), `workspace_switch`. Defaults: `agents_list`, `agents_get`, `modes_list` and `agents_run` action `status` derive `allow`; `agents_spawn` derives `ask` for `spawn`/`send`/`retry`/`stop` and `allow` for `history`; mutating tools derive `ask`, including `tools_catalog` (operations `agents`), `agents_create`, `agents_manage`, `agents_handoff`, `workspace_switch`, `modes`, `mode_presets` and `agents_run` `send`/`stop`. `agent_change_set` and `agent_change_revert` have an internal `allow` gate that skips only the derived default `ask` (the change-set/approval flow controls them); an explicit `tool:` `ask` or `deny` policy is honored, and an explicit `allow` passes. `agents_create` and `agents_manage` add a forced ask when `permissions` is set on a top-level agent. Subagents cannot use this pack (nesting ban); the group is `agents`. See [Agents and threads](/tools/reference/agents/) and [Subagents](/agents/subagents/).

## Org admin

`name: "org-admin"` — root-level organization administration. Tools: `org_unit` (`create`, `update`, `delete`, `chain`, `member_add`, `member_update`, `member_remove`, `actor_primary_unit_set`), `org_member` (`list`, `update`, `remove`), `org_agent_owner_set`, `org_board_unit_set`, `org_escalation_policy` (`list`, `create`, `update`, `delete`, `preview`, `events`), `org_team_bootstrap`. No settings or skills; the pack injects root-trust instructions ("runs on the tool grant, not a person capability; departed/inactive acting agents are rejected; grant only to the master/configuration agent"). Group `org-admin`. Static operations include `write` (or `read` + `write`) on every tool and three tools have side effect `destructive`, so every org-admin tool derives `ask` for every action, including reads; per-action or tool policies can allow specific calls. Host/main runtime only; fleet placement does not register these tools. Destructive actions require `confirm: true` (`org_member` remove also `acknowledge: true` on impact).

## Manager

`name: "manager"` — org observation and Eval Lab. Tools: `manager_pulse`, `usage_report`, `issue_export`, `eval_preset`, `eval_suite`, `eval_runner`, `eval_variant`, `eval_experiment`, `eval_participant`, `eval_trial`. No settings or skills. Group `manager`. `manager_pulse`, `usage_report`, `issue_export` and `eval_runner` are read/`allow`; action-merged Eval Lab tools declare `sideEffect: write` with per-action `sideEffectFor`: read actions derive `allow` (`eval_preset` `list`/`get`, `eval_suite` `list`/`get`/`export`, `eval_variant` `list`/`get`/`diff`/`compare`, `eval_experiment` `get`/`list`/`wait`, `eval_trial` `trace`) and write actions derive `ask` (`eval_preset` `fork`; `eval_suite` `create`/`create_version`/`import`; `eval_variant` `create`/`promote`; `eval_experiment` `create`/`start`/`rerun`/`run_participant`/`cancel`/`cancel_participant`; all `eval_participant` actions; `eval_trial` `retry`/`grade`/`set_verdict`). `eval_variant` action `promote` also has a forced `ask` gate and requires `confirm: true` (explicit owner confirmation). Owners can add `tool:<name>` / `tool:<name>:<action>` policies for finer control. See [Org and admin tools](/tools/reference/org/) and [Eval Lab](/workspace/eval/).

## Directory

`name: "directory"` — read-only organization directory: `org_directory` (`directory`, `unit`, `chart`). No settings or skills; opt-in pack (not on by default). Operations `read`, side effect `read`, default `allow`. Group `directory`. In host wiring the runtime injects a `team` context note at run start independently of whether the directory pack is granted. Excludes helper/delegate agents by default (`includeDelegates: true` includes them), caps directory at 100 actors / 200 units and chart at 200 units / depth 20.

## Decision

`name: "decision"` — `decide`, calibrated probability questions (`boolean`, `choice`, `score`, `box`) about one shared state, up to 16 questions per call. Settings: `provider` and `model` (strings; empty follows the org decision model / first attached decision model). Side effect `read`, no operations, default `allow`. No skills. Settings form shows resolved/pinned model, supported question types, mechanism and rate limits; a pinned model not attached as a Decision model is flagged.

## Add-on and runtime sources

Beyond built-in packs, the host also contributes:

- **Host base tools** (`source: "host"`) from installed plugins/runtimes.
- **MCP servers** (`source: "mcp:<serverId>"`) when granted via the agent `mcpServers` list; tools are deferred by default and named `<serverId>__<tool>`.
- **Add-on packs** registered under `<addonId>.<pack>` with exposed names `<pack>_<tool>`; the project UI labels them with the pack title and add-on name.
