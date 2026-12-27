---
title: "Glossary"
order: 8
description: "Definitions of Harnesys terms across core model, agents, work management, infrastructure, and integrations."
---

# Glossary

Short definitions with pointers to the detailed pages. The architecture overview is in [How Harnesys works](/start/how-it-works/) and key concepts in [Key concepts](/start/key-concepts/).

## Core terms

| Term | Definition |
| --- | --- |
| **Organization (org)** | The ownership and isolation boundary identified by a UUID (`orgId`). Has its own database, settings, vault, members, sources, agents, threads, boards, workflows, automations, and add-ons. |
| **Machine / host** | A process and data home running `harnesys-host`. A machine can hold several organizations; its config lives in `config.json`, its org registry in `machine.json`. |
| **Relay** | The host that owns an organization's database, files, and fleet coordination (`role: "relay"` in `machine.json`). |
| **Worker** | A fleet node that joins a relay organization with an invite code, stores `nodes/<orgId>.json`, connects over WebSocket, syncs config, sends presence, and accepts work tickets. |
| **Fleet node** | A `relay` or `worker` entry in the organization's fleet with status `online`, `offline` (after 90 s without presence), or `draining`. |
| **Actor** | A user or agent identity in the org directory (`kind: user | agent`), with status `active`, `inactive`, or `departed`. Actors own, assign, and receive work. |
| **Desk / WebUI** | The React single-page app served by `harnesys-web` (also bundled in the desktop app and installable as a PWA). |
| **CLI** | The `harnesys` binary for login, owner bootstrap, fleet commands, diagnostics, and host/web binary updates. See [CLI](/cli/). |
| **Desktop app** | Tauri shell around the WebUI that bundles and spawns `harnesys-host` plus assets. |
| **Source** | A registered working location: host-bound folder, SSH host path, or add-on cloud source. The default source created per org is named `Workspace`. Sources carry optional git metadata and worktrees. |
| **Project** | The UI route/context for a source (`projectId`) or an org-level section. Projects, file tabs, terminals, git operations, and agent workspaces reference sources. |
| **Session (web)** | An authenticated user session with an access token (10 min TTL) and rotating refresh token (7-day idle / 30-day absolute expiry). |
| **Session (CLI)** | The relay tokens stored in `<HARNESYS_HOME>/session.json` for CLI host commands. See [Session files](/cli/sessions/). |

## Agent terms

| Term | Definition |
| --- | --- |
| **Agent** | An org-scoped actor plus configuration: instructions, graph, tool allowlist, packs, skills, MCP/plugins, modes, permissions, budget, shared sources, context/compaction, memory policy, and hooks. Top-level agents have threads; delegates (`parentId`) are spawned one-shot children. |
| **Agent graph** | `config.graphJson`: nodes (`core:start`, `core:end`, `llm:generate`, `tool:call`, control nodes) and edges with optional `when` expressions; `primary` names the default model node. |
| **Mode (execution mode)** | A layer over an agent or org preset that adds instructions and narrows tools, packs, disabled tools, exposure, skills, and permissions for a run. Mode ids are slugs; `default` is reserved. |
| **Pack** | A capability bundle of tools (and sometimes settings) granted to an agent, such as files, shell, web, agents, issues, memory, workflows, or an add-on tool pack. |
| **Tool** | A callable operation exposed by a pack, host, MCP server, or core service, with input schema, operations, side effect, and permission gate. |
| **Skill** | A `SKILL.md` directory (frontmatter + instructions + supporting files) discovered from system, org, host, plugin, or source tiers. |
| **Hook** | An agent lifecycle handler (`command`, `http`, `mcp_tool`, `prompt`, `agent`) bound to one of the 19 hook events, producing effects such as block, context, or stop. See [Events](/reference/events/). |
| **Permission gate** | Per-tool/action decision `allow`, `ask`, or `deny` from explicit maps or derived defaults; `ask` parks the run for approval. |
| **Approval** | A parked request requiring a user decision (`tool`, `spend`, `memory`, `question`, `file_access`, `agent_change`) with scope `once`, `run`, or `always`. |
| **Execution profile** | A named placement target grouping hosts/fleet nodes with isolation `host` or `container` (optional Docker image); the `local` profile is the default. |
| **Budget** | Per-run limits (`maxSteps`, `maxTokens`, `deadlineMs`, policy, warning/extension knobs) plus optional daily USD cap. |
| **Context / compaction** | Context files and prompt history injected into a run; compaction summarizes old messages when the threshold is reached, with protect tails, microcompaction, and rapid-refill/failure guards. |
| **Shared source** | An org source explicitly shared with an agent at `read` or `edit` level; spawns may only lower levels. |
| **Memory / knowledge** | Memory stores durable session/long-term facts and pins; knowledge indexes shared source files into searchable chunks. |

## Work terms

| Term | Definition |
| --- | --- |
| **Thread** | A conversation record (`direct`, `chat`, `group`, `issue`, `workflow`, `subagent`) with members, visibility `org`/`members`, policy (history, responder, context files, feedback), workspace reference, and run activity. |
| **Run** | One agent execution in a thread, status `queued`, `running`, `needs_input`, `waiting`, `completed`, `failed`, `cancelled`, or `dead_lettered`. |
| **Issue** | A card on a board with status, priority, type, labels, assignee, dependencies, attachments, optional source/worktree binding, and execution history. |
| **Board** | A collection of columns (statuses) and rules; status categories are `backlog`, `started`, `finished`, `cancelled`, with one entry column. |
| **Rule** | A board automation with trigger (`status_entered`, `issue_created`, `run_settled`, `script_settled`, `workflow_settled`), ANDed conditions, guards, and ordered actions. |
| **Guard** | A pre-dispatch check (`has_source`, `has_branch`, `has_label`, `has_not_label`, `no_open_blockers`) with `block`, `needs_owner`, or `skip` on failure. |
| **Script step** | A board rule `run_script` action settled as `completed`, `failed`, `timeout`, or `cancelled`, optionally gating dispatch with a phase and verdict. |
| **Department / unit** | A hierarchy node (`division`, `department`, `team`, `squad`) with lead/deputy/member roles used for assignment and escalation chains. |
| **Escalation policy** | A per-unit policy reacting to an escalation event kind with ordered steps (notify/set status/etc.) and status-age conditions. |
| **Feed** | A reverse-chronological stream of events and entries with rules, filters, and attachments. |
| **Workflow** | A published graph-based automation definition with versions, steps, budgets, retries, human tasks, and run history. |
| **Workflow run** | One execution of a published workflow version with status, outcome, verdict, steps, amendments, and artifacts. |
| **Automation / trigger instance** | A configured trigger (`fire`) bound to an agent, thread, notification, or script; platform-owned `subscription` triggers wake on catalog events. |
| **Preset** | A reusable agent bundle (`harnesys.agent-preset` archive) or board definition (`harnesys.board-preset`), origin `system`, `user`, or `registry`. |
| **Eval bench / Eval Lab** | Evaluation workspaces: benches with participants and prompts, and labs with variants, suites, trials, scorecards, and artifacts. |
| **Dashboard / widget** | A doc-defined grid of widgets bound to dashboard data sources, with actions and refresh modes. |

## Infrastructure terms

| Term | Definition |
| --- | --- |
| **HARNESYS_HOME** | Data home (`~/.harnesys` default, `/data` in Docker) containing config, databases, org files, keys, and the CLI session. See [Data paths](/reference/paths/). |
| **org.db** | Per-organization SQLite database (or Postgres tables in Postgres mode) holding agents, threads, runs, issues, boards, workflows, vault, fleet, etc. |
| **machine.db / identity.db** | Machine-level settings/presets/EULA and identity/users/sessions/memberships/capabilities databases (Postgres in Postgres mode). |
| **Storage mode** | `sqlite` or `postgres` resolved from `STORAGE` and `DATABASE_URL`; `sqlite` wins when explicitly set. |
| **Node identity** | `<HARNESYS_HOME>/nodes/<orgId>.json` with node id/name, relay URL, token, and ticket key for an enrolled worker. |
| **Ticket** | A signed node ticket/permission grant used by a browser/worker connection; node ticket grants include scopes such as `terminal.open`, `terminal.open:ro`. |
| **Capacity** | Admission limits across organization, board, column, agent, and provider/model scopes; over-limit runs are queued with a position. |
| **Lease** | A time-bounded claim on a run or model-concurrency slot with TTL, renewal, and stale-lease recovery. |
| **Event bus** | The per-organization publish/subscribe bus carrying `platform:*` and add-on events; the event catalog lists names, schemas, and dedup rules. |
| **Master key / vault** | `master.key` (or `HARNESYS_MASTER_KEY`) encrypts org vault secrets; `secret` values are capped at 64 KiB. |
| **VAPID** | Web Push keys (`push-vapid.json` or `HARNESYS_VAPID_*`) and subject used for browser push notifications. |
| **SSE / WebSocket** | Server-Sent Events stream live org/watch, add-on, and run updates; WebSocket carries terminal sessions and worker fleet traffic. |
| **Bundle assets** | Presets, skills, add-ons, and ripgrep staged in `assets/`, resolved via `HARNESYS_BUNDLED_ASSETS` / `HARNESYS_ADDONS_DIR`. |

## Integration terms

| Term | Definition |
| --- | --- |
| **Add-on** | A versioned package (`id`, semver, platform major, manifest contributions) running out-of-process with declared permissions, connections, optional data database, and activation `lazy` or `resident`. |
| **Add-on instance** | An installed/enabled add-on for an organization with grants, config, trigger instances, data, and runtime state; packages are separate from instances. See [Add-ons](/integrations/addons/). |
| **Contribution / family** | A named piece of functionality an add-on declares in its manifest (`tool-pack`, `trigger`, `event`, `notification`, `route`, …), validated by the family's schema version. |
| **Connection** | A named requirement in an add-on manifest (`id`, `accountKinds`, `cardinality` one/many) resolved to bound accounts in an org. |
| **App / account / binding** | Apps describe a connector provider kind and its fields; accounts are connected credentials/identities bound to an app; bindings link accounts to add-on connections. |
| **Connector** | UI/integration term for apps and accounts used by agents (Settings → Connectors), including Google and GitHub apps with OAuth/device flows. |
| **MCP server** | A Model Context Protocol server (`stdio`, `http`, or `sse`) configured at org level in `mcp.json` or contributed by a plugin/add-on, exposing MCP tools to agents. See [MCP servers](/integrations/mcp/). |
| **Plugin** | A Claude-compatible or Agent Plugins-format package discovered/installed from local paths, git sources, or Claude marketplaces; contributes skills, commands, agents, hooks, MCP/LSP servers, and output styles with grants `content`, `process`, `network`. See [Plugins](/integrations/plugins/). |
| **Marketplace** | A synced plugin registry checkout (`marketplaces/<registryId>`) of kind `claude-marketplace`. |
| **Browser engine / credential** | A managed browser binary (Chromium/Brave/etc.) and stored site login credential used by browser tools; login attempts are recorded and credentials can be locked. |
| **Webhook** | An incoming HTTP endpoint (connector apps, add-ons, triggers) validated by signature or secret and rate-limited; outgoing notifications can target webhook channels. See [Webhooks](/automation/webhooks/). |
| **Trigger / subscription** | A configured automation source: an add-on trigger kind, a schedule, a webhook, or the platform `subscription` kind matching catalog event patterns with optional payload filters. |
| **Grant** | A persisted user consent entry: tool policy keys (`op`), file/shell/SSH rules, operation grants, add-on permission grants, or plugin grant classes. |
| **Capability** | A tool/skill/source grant resolved for an agent at run time; the capability registry explains each item as granted, deferred, dropped, or denied with a reason. |
