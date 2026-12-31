---
title: "Project skills and MCP"
order: 12
description: "Skills discovered in project repositories, how MCP servers are configured and granted, and how project-level entries combine with organization settings."
---

## Project skills

A project contributes skills through its repository files. Every source attached to the organization is scanned for `SKILL.md` files; the result appears in **Settings → Skills** under **Sources** with the source name as a chip. Scanning runs on the server's local checkout (it is cached for 60 seconds), skips symlinks and ignored paths, and limits a repository to depth 12, 500 skill directories, and 20,000 scanned entries. Both `.gitignore` and `.harnesysignore` are respected, with `.gitignore` exceptions for skill container folders.

Skills are preferred when they live inside conventional containers: repository root, `skills/`, `skills/.curated/`, `skills/.experimental/`, `skills/.system/`, `.agents/skills/`, or `.claude/skills/` (up to three levels below a container). A `SKILL.md` elsewhere is still found but is marked `outsideContainer` and gets source-origin lint warnings. When the same skill name appears more than once in one repository, the candidate with the best rank wins: container location first, then shallower depth, then lexicographic path; duplicate directories are recorded as `duplicate-name` diagnostics.

A source skill is listed with its name, description, optional `when_to_use`, path, and lint warnings. Source skills are read-only in the UI: there is no edit or delete action, and deleting the file in the repository is the way to remove one. Whether they can actually be loaded is controlled by the organization's **Auto-load** switch (`skillsSourceAutoLoad`, on by default in the schema): when off, source skills are still listed but shown with a **not loadable** chip. Per-agent availability also requires the source to be shared with that agent (`sharedSourceIds`), which the effective-skills endpoint `GET /api/orgs/:orgId/skills/effective?agentId=…` reflects.

For the skill file format and authoring rules, see [Authoring skills](/skills/authoring/). For organization-owned skills and installing from repositories or the marketplace, see [Organization skills](/skills/org/) and [Skills marketplace](/skills/marketplace/).

## Project MCP servers

There is no per-project MCP configuration file. MCP servers are configured once per organization in `<HARNESYS_HOME>/orgs/<orgId>/mcp.json` and are shared by every agent in that organization; installed plugins can also contribute servers (their IDs are prefixed `plugin:<pluginName>:<serverId>` and they cannot be edited or deleted from the org file). The helper layer used by project components (`listProjectMcpConfig`, `upsertProjectMcpServer`, `setProjectMcpServerState`, `restartProjectMcpServer`) resolves the project's organization and calls `/api/orgs/:orgId/mcp`; the add/edit dialogs describe the write as organization-level `mcp.json`. Do not expect a repository's `.harnesys/mcp.json` to be loaded.

Because servers are organization-wide, a project does not add its own servers. Instead, exposure is narrowed per agent: a server's tools are available only when the agent's `mcpServers` list grants that server ID, and plugin-provided servers may additionally need a one-time **Approve** or a grant in the **Plugins** tab (`blocked_by_grant` states show `blocked · needs server approval` or `blocked · needs grant: <class>`). A server disabled in `mcp.json` (`enabled: false`) or stopped from the UI is listed but has zero live tools.

For MCP concepts, transports, configuration format, tool naming, and vault-backed values, read [MCP servers](/integrations/mcp/).

## Precedence with org settings

Source skills are the lowest-priority tier: system (`5`) > organization (`4`) > host (`3`) > plugin (`2`) > source (`1`). A source skill with the same name as a higher-tier skill is listed and loaded under the higher-tier entry. Source skills enter the run registry only when `skillsSourceAutoLoad` is on (default `true`); `skillsPolicy: "open"` (default) makes every org-visible skill loadable, while `restricted` limits a run to the agent's `skills` allowlist. The full tier table, settings, and UI behavior are in [Skills overview](/skills/#skill-scopes) and [Organization skills](/skills/org/#enabling).

MCP has one configuration layer: organization `mcp.json` entries plus plugin-contributed servers are merged for display and runtime, and per-agent `mcpServers` grants decide which server tools an agent may call. Reloading invalidates the plugin runtime and restarts MCP for the organization; restarting a single server restarts the MCP pool for that organization and then re-reads config. When the runtime cannot start a server, the row shows `Offline — <error>` with the current runtime error instead of only a stale `lastCheck`.

## Managing from UI and files

Organization skills (create, install, update, delete, Reset to bundled) are managed in **Settings → Skills**, the chat composer's **Skills** button (next to **Prompts**) or `/skills` attaches a skill to a message, and MCP servers in **Settings → MCP** (**Form** and **JSON** tabs, Stop/Start, Restart, Approve, Reload). The full field-by-field UI flow, `mcp.json` schema, vault placeholders (${secret:key} / ${var:key}), error messages, and management endpoints are documented in [Organization skills](/skills/org/#installing-and-editing) and [MCP servers](/integrations/mcp/).

Files and paths:

| What | Location |
| --- | --- |
| Organization skills | `$HARNESYS_HOME/orgs/<orgId>/skills/<name>/SKILL.md` (installed skills also contain `.harnesys-skill.json` sidecar metadata) |
| Organization MCP config | `$HARNESYS_HOME/orgs/<orgId>/mcp.json` |
| System skills | `$HARNESYS_HOME/skills` (bundled seed; reset from UI) |
| Host skills | `~/.agents/skills` on the host (read-only) |
| Project/source skills | `SKILL.md` in the repository root, `skills/`, `skills/.curated\|.experimental\|.system/`, `.agents/skills/`, or `.claude/skills/`, plus other non-ignored directories |

Because source skills are ordinary repository files, they ship with the project through Git and appear wherever the source is checked out. Related workspace behavior is described in [Project settings](/workspace/project-settings/) and [Projects and sources](/workspace/projects/).
