---
title: "Capabilities"
order: 4
description: "Tools, skills, MCP servers, plugins, and packs granted to an agent, and how allowlists and defaults are resolved."
---

## Tools

The **Capabilities** category has four tabs with counters in the form `total/on`: **Tools**, **Plugins**, **MCP**, and **Skills**. The Tools tab lists every tool from the organization's pack catalog plus host tools, MCP tools, and plugin tools that are visible to this agent, grouped by source: pack title, **Host tools**, `MCP · <server>`, or `Plugin · <plugin>`.

The tab operates in one of two modes:

- **All granted tools** (`tools` is unset) — every tool from the granted packs, host, and connected servers is available. Switching any tool off converts the agent to an explicit selected list.
- **Selected tools** (`toolsJson` is an exact allowlist) — only tools switched on can be called. Tools added later by a pack upgrade stay off until switched on. **Use all tools** clears the explicit list after confirmation; pack grants stay as they are.

Per tool row:

- a switch controls whether the tool is callable;
- the **Deferred On/Deferred Off** toggle marks a pack tool as deferred (exposed through the deferred tool catalog and loaded with `load_tools`) or direct. Deferred tools cost no schema tokens until loaded; see [Deferred tools](/tools/deferred/);
- **Policy** picks `Allow`, `Ask`, or `Deny` for the tool (`tool:<toolName>`), falling back to the tool's catalog `defaultGate` when unset (`default` chip);
- tools with static or dynamic `action` parameters show **Actions** rows for per-action overrides (`tool:<toolName>:<action>`), and dynamic-action tools accept an action name to gate.

Core tools stay available and locked while the `core` pack is on ("Core tools stay available while the core pack is on"). A tool can be locked for other reasons: pack not granted, pack disabled by the owner, invalid pack configuration, host/fleet does not provide the pack (`Unavailable at runtime`), or a mode removed it. Requested tool names that are unknown or unavailable are shown under **Requested tools unavailable** and remain requested until removed.

The full gate precedence and approval behavior is described in [Tools and permissions](/tools/permissions/).

## Capability packs

Pack grants and per-pack settings live in `config.capabilitiesJson` (an assignment map of pack name to `true`, `false`, a null/empty marker, or an override object with `spec`, `disabledTools`, and `exposure`). The Tools tab toggles a pack with its group-level switch and expands pack settings when available:

- **files** — optional `root` override (empty inherits the thread workdir) and a blocklist of globs per line; empty uses built-in defaults that block VCS and build directories (`node_modules`, `dist`, `.git`, etc.) and protect secret files.
- **shell** — `Default timeout (ms)`, clamped to 1–600000, default 120000. Allow/deny command patterns come from the Rules section, not from this field.
- **agents** — **Own delegates only** narrows `agents_manage` update to delegates created by the agent (delete is always limited to own delegates); **Self-administration** allows `agent_change_set` on the agent itself.
- **web** — search overrides, browser engines, pack logins.
- **image**, **decision** — pack-specific settings.
- **semantic-memory** — **Auto-project long** (default on) and **Auto-project session** (default off). Projection limits and relevance live in the agent Memory policy.
- **knowledge-memory** — `topK` for `knowledge_search`, default 5.
- **pin-memory** — `maxItems`, default 32.

If a pack's stored settings fail validation, the server reports an issue; the UI shows **Configuration invalid** with the pack and reason, and the pack switch and its tools become non-editable until the owner fixes the values. See [Capability packs](/tools/packs/) and the catalog under [Tools](/tools/).

## Skills

Skills are not exclusive tool grants. The Skills tab note states: "Recommended skills are reminders only — every org-visible skill stays available to all agents through `skills_list` and `load_skill`. Enabled switches add a compact manifest to the agent context."

- Switching a skill on adds its name to `agent.skills`. At runtime, recommended skills are rendered into a `<recommended-skills>` context block with instructions to call `load_skill` when the task matches a description or when-to-use.
- The Skills tab groups entries into **Direct** and plugin groups; plugin-provided skills carry a `<plugin>:` prefix and are only available while the plugin is enabled. Turning a plugin off strips its skills and MCP servers from the draft.
- Under the default `open` skills policy, organization-visible skills (system, host, organization, plugin, source) remain discoverable through `skills_list`; under `restricted`, the agent's `skills` allowlist limits which skills are available. An agent can also be given one-off requested skills for a run and mode skills that are force-loaded with their full body in the `<mode>` context block.
- Skills policy (`open` or `restricted`) and enabled state are organization settings under Settings → Skills.

See [Skills](/skills/) and [Organization skills](/skills/org/).

## MCP servers

The **MCP** tab lists servers from the organization MCP configuration. Switching a server on adds its `serverId` to `agent.mcpServers`; only attached servers contribute MCP tools to the agent's capability catalog. Server identifiers from plugins use the form `plugin:<plugin>:<serverId>` and are managed by enabling the plugin, appearing in the plugin group.

MCP tools appear under `MCP · <server>` in the Tools tab with the same switch, deferred toggle, and policy controls. Hooks of type `mcp_tool` validate that the named server is in the agent's `mcpServers`. Configuration, transports, and connection status are covered in [MCP](/integrations/mcp/).

## Plugins

The **Plugins** tab toggles entries in `agent.enabledPlugins` (a map of plugin name to boolean). Each plugin card shows its description or inventory (`X skills · Y hooks · Z agents · W commands`) and lists the skills, servers, and hooks it would grant when enabled; when the agent is unsaved it says "Save the agent to list granted skills, servers or hooks." An enabled plugin contributes its native components to the agent's effective capabilities and its command prompts to the agent's prompt picker; components blocked by plugin grants appear as denied in the capability explanation. See [Plugins](/integrations/plugins/).

## Allowlists and defaults

- **Legacy grants.** Agents created before explicit pack grants existed (marked defaulted) start with grants for `core`, `files`, and `shell`. Capability edits mark `capabilitiesExplicit: true`, which is preserved when grants are unchanged.
- **Tool allowlist.** When `toolsJson` is present, it is the complete list of project tools the agent may call. Core tools remain exempt while core is on. Unknown tool names fail validation with the nearest matches; tool aliases are canonicalized.
- **Pack overrides.** A pack assignment can disable individual tools in `disabledTools` or override tool exposure. Turning a pack off stores a falsy assignment; granted packs are objects/`true`.
- **Effective status.** The agent capability view returned by the server explains each item with source and status: `granted`, `deferred`, `disabled`, `misconfigured`, `runtime-unavailable`, `dropped-by-mode`, `denied-by-universe`, `denied-by-permission`, or `overrode-host`. This is what the Tools tab renders and what `agents_get` reports.
- **Inheritance.** Delegates get only what their own record grants plus what the spawning call narrows; they never inherit the parent's tool set. Mode definitions can further restrict tools, disabled tools, packs, and exposure, but cannot expand beyond the agent's grants.

Changes here take effect on the next run. Agents with **Self-administration** can request changes to their own capabilities through `agent_change_set`; self narrowings and exact undos apply immediately, expansions and cross-agent changes require owner approval.
