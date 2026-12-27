---
title: "Plugins"
order: 2
description: "Installing, browsing and configuring organization plugins, their component statuses, grant classes, MCP servers and user options."
---

## What plugins are

A plugin is a directory that follows one of two layouts:

- **Agent Plugins**: a root `plugin.json` manifest, optional `mcp.json`, and conventional directories such as `skills/`, `commands/`, `agents/`, `hooks/`, `lsp/`, `monitors/`, and `com.harnesys.studio/` extension inventory.
- **Claude-compatible**: a `.claude-plugin/plugin.json` manifest, optional `.mcp.json` (or a `mcpServers` object), and conventional component files. The loader also accepts a `marketplace.json` catalog entry synthesized into a `.claude-plugin/plugin.json` during catalog install.

On load, the plugin is parsed into an IR with an identity and a list of typed components. Supported native component kinds are `skill`, `command`, `agent`, `hook`, `mcp-server`, `lsp-server`, `monitor`, `path-entry`, `setting-default`, and `config-option`. Component kinds such as `theme`, `workflow`, `channel`, `output-style`, and `eval` are recorded as inert because this host does not execute them. Each component has a status:

| Status | Meaning in the UI |
| --- | --- |
| `native` | Supported and ready to run |
| `inert` | Parsed but not executable on this host, with a reason |
| `blocked_by_grant` | Requires a grant class, or one-time server approval for a stdio MCP server |
| `dropped` | Rejected during parsing; the diagnostics name the file and pointer |

A plugin summary shows its format (`agent-plugins`, `claude-compat`, or `unknown` when it failed to attest), version, source, revision, component counts and diagnostics. The installed list's expandable detail shows a component matrix grouped by status, the source git URL/path, revision, node, registry and the component source pointers.

## Installing

Open organization **Settings → Agent setup → Plugins**. The page has three tabs: **Installed**, **Discover**, and **Marketplaces**. Plugin routes require `OrgAccessGuard` (organization membership); mutations (install, update, grants, approvals, options, remove) additionally require `org.update` (`OrgUpdateGuard`), while listing and catalog checks are readable by any organization member.

From **Installed**:

- **Reload** re-reads the installed plugin list and invalidates the plugin runtime.
- **Install from git** opens a dialog with **Source** (`owner/repo` shorthand or any full git URL), an optional **Subdirectory** field and an optional **Ref** (branch, tag or commit). The API install body accepts `source` (+ optional `ref` and `subdirectory`) for git sources, `path` for a local directory on the host (API only), or `registryId` + `pluginName` for a marketplace catalog entry. `registryId` without `pluginName`, `subdirectory` without `source`, and a body with both `path` and `source` are rejected; an empty source/path/registry is rejected with `Provide path (local directory) or source`. GitHub shorthand `owner/repo` resolves to `https://github.com/owner/repo.git`; clone runs `git clone --depth 1` and an explicit ref is fetched shallowly and checked out. Clones time out after 120 seconds and never prompt for git credentials.
- After installation the plugin checkout is copied to `$HARNESYS_HOME/orgs/<orgId>/plugins/<name>`, and a data directory is created at `$HARNESYS_HOME/orgs/<orgId>/plugins-data/<name>`. A plugin with an existing name is rejected with a conflict. The plugin name comes from the install `pluginName` or the manifest identity, falling back to the directory name. For a git `subdirectory`, the whole checkout (including `.git`) is copied to `plugins/<name>` and the plugin root is `plugins/<name>/<subdirectory>`; the subdirectory must stay inside the cloned repository and exist, otherwise the install fails with `path escapes repository root` or `plugin directory not found`.
- **Update** refreshes the installation: git checkouts fetch the configured branch (or a supplied `ref`) and reset/checkout; a local-directory install copies the source directory again. **Remove** deletes the checkout and record; the API's optional `deleteData=true` also removes the plugin data directory. The remove dialog notes that a shared checkout is deleted only when no other node uses it.

From **Discover**, search the catalogs from connected marketplaces and filter by category and format. Catalog entries show the registry, format, compatibility percentage, warning/error counts and an **unsupported** chip when not installable. For entries bundled with a relative path the catalog is scanned on marketplace sync; external entries have a **Check** action that stages the source and computes compatibility without installing. **Install** opens a confirmation dialog and calls the catalog install path. Catalog install sources supported by the host are `relative`, `github`, `url`, and `git-subdir`; `npm` and `archive` source types are recognized by the schema but rejected at install time as unsupported. A catalog entry that is not installable reports `unsupportedReason`.

**Subdirectory** applies to git sources only; to install a local checkout use the API `path` property (the dialog has no local-directory field). The **Ref** field works with a git source and its subdirectory.

The **Installed** tab also has a **Configure** action on each plugin. Its dialog shows the component matrix, the required grant classes computed from native components, grant-class checkboxes and any config-option fields. Saving sets options (one API call per option) and then replaces the grant classes; the button reads **Grant and enable**. The same controls are available inline when expanding an installed plugin: grant checkboxes apply immediately, option fields have a **Save options** button, and components blocked on server approval have an inline **Approve** button.

## Registries

Marketplaces were previously named registries in the API; the only schema kind is `claude-marketplace`. The **Marketplaces** tab lists each marketplace with its name, kind, source, local path, revision, last sync/error and **Refresh** and remove actions. **Add** accepts a marketplace source:

- `owner/repo` or a git URL — cloned to `$HARNESYS_HOME/marketplaces/<id>` and synced by pulling the checkout;
- a URL ending in `marketplace.json` (with an optional query string) — downloaded to `marketplace.json` under the marketplace directory.

The marketplace ID is a slug derived from the source (`owner-repo` for GitHub shorthands). Adding a marketplace immediately syncs it: it looks for `.claude-plugin/marketplace.json` or `marketplace.json`, parses entries, enriches relative entries by loading each bundled plugin directory, and replaces the stored catalog. A sync error keeps the marketplace record with `lastError`. When the catalog is opened and no marketplace exists yet, the host seeds `anthropics/claude-plugins-official` as the default source; it is not synced until refreshed or installed from.

Removing a marketplace deletes the catalog source and its checkout, but already installed plugins stay installed. The marketplace endpoints are `/api/plugin-registries` (`GET`, `POST`, `POST :id/refresh`, `DELETE :id`) and `/api/plugin-catalog?q=&registryId=` for the catalog list. Marketplace catalog entries can be renamed; install resolves a rename chain up to 10 hops when a catalog plugin name is not found directly.

## Org vs project

In the current server, plugin installation, grants, options, approvals, checkouts and data are **organization-scoped**. There is no separate project plugin directory or project-scoped install record. The UI entries that live in project settings (`PluginsInstalledTab`, `PluginsDiscoverTab`, `PluginsMarketplacesTab`) take the organization ID as their `projectId` and call the `/api/orgs/:orgId/plugins` and marketplace APIs. The settings navigation exposes the same surface under organization **Settings → Agent setup → Plugins**.

Plugin contributions are similarly merged at organization runtime level: all installed plugins are loaded into one organization bundle, and their native MCP servers are merged with the organization `mcp.json` (with plugin server IDs `plugin:<pluginName>:<serverId>`). Only the per-agent enablement described below is narrowed per agent.

## Enabling per agent

An agent's **Capabilities → Plugins** tab lists installed organization plugins with a switch per plugin. The switch writes the agent's `enabledPlugins` map. What the switch controls:

- Plugin-provided **subagents** appear in the agent's roster only when the plugin is enabled for that agent; plugin agent definitions are resolved for the agent only then.
- Plugin **hooks** are attached to the agent's hook bindings only when the plugin is enabled for the agent (plugin hooks for disabled plugins are not included in the capability view either).
- Plugin **path entries** are added to the agent's executable path only when enabled.
- Capability explanations mark plugin components in the agent's **Plugins** view only when the plugin is enabled; the expansion lists the plugin's skills, MCP servers and hooks that the agent has access to.

Plugin MCP servers are not solely driven by this switch. They are listed in the agent's **Capabilities → MCP** tab grouped under the plugin name, and each server must be added to the agent's `mcpServers` allowlist to expose its tools. A plugin's contributed `skill` components (and markdown command files, which are exposed as skills) appear in the organization skill registry prefixed with the plugin name as `<plugin>:<skill>`; the agent's **Skills** tab lists them with that name, and the Skills page chip marks the origin as the plugin. Plugin subagent IDs are `<plugin>:<agentName>`, and tool names from plugin-provided MCP servers use the `mcp__plugin_<sanitizedPlugin>_<sanitizedServer>__` prefix.

The plugin enable dialog also shows **Required grant classes** derived from native components (`content`, `process`, `network`). A plugin with no grants has content components inactive until `content` is granted; hooks with command handlers and stdio MCP servers need `process`; HTTP hooks and remote MCP servers need `network`. These grants are organization-wide, not per agent. The dialog's **Grant and enable** action saves both options and grant classes and applies from the next tool/run resolution. The inline **Configure** path behaves the same; expanding an installed plugin applies grant changes immediately.

## Permissions and data

Plugin grants are three boolean classes stored on the plugin record:

| Class | What it gates |
| --- | --- |
| `content` | Skills, commands, agents, settings defaults and config options |
| `process` | Command hooks, stdio MCP servers, LSP servers, monitors and path entries |
| `network` | HTTP hooks and remote (HTTP/SSE) MCP servers |

Gating is applied when the organization runtime loads plugins: native components whose required class is not granted become `blocked_by_grant` with the class or reason exposed in the MCP and Plugins UIs. Native stdio MCP servers additionally require one-time approval through `POST /api/orgs/:orgId/plugins/:name/approvals` with `{ serverId }`; without approval the component is `blocked_by_grant` with `needs_server_approval`. Approval is stored in `plugin_approvals`, and a server can still be disabled per organization through `plugin_server_state` (the **Stop** action in MCP settings). Plugin hooks that require a grant are similarly blocked.

Plugin options come from `userConfig` in the manifest or `config-option` components. Non-sensitive values are stored in the plugin record; sensitive options are stored in the organization secret store under `plugin:<name>:<key>`, returned masked as `••••••••` in summaries, and never returned in plain text. Options are substituted into plugin command hooks, MCP server configs and LSP server configs through `${user_config.KEY}` references; unresolved non-sensitive substitutions drop the affected hook or server with a diagnostic. Environment option variables are also exposed as `HARNESSYS_PLUGIN_OPTION_*` when command hooks are resolved.

Installed plugin files live in `$HARNESYS_HOME/orgs/<orgId>/plugins/<name>` and data in `$HARNESYS_HOME/orgs/<orgId>/plugins-data/<name>`. Plugin stdio commands and command hooks execute on the host with the host user's permissions; the UI warns about this in the grant descriptions. Plugin MCP standard output/error is not a sandbox boundary. For diagnostics, each installed item carries codes such as `unsupported_schema_version`, `invalid_manifest`, `unknown_manifest_field`, `path_escapes_root`, `invalid_plugin_name`, `invalid_component_path`, `server_config_invalid`, `mcp_vault_key_missing`, `dependency_unsatisfied`, `dependency_cycle`, `blocked_by_grant`, `needs_server_approval`, `hook_failed`, `hook_timeout`, `lsp_shadowed`, `source_unsupported`, and `unsupported_tool`; the chip counts errors and warnings and expanding the plugin lists each diagnostic with its path. Plugin loading also records inert components (for example themes and workflows) as inert rather than silent successes. For MCP configuration semantics used by plugin servers, see [MCP servers](/integrations/mcp/).
