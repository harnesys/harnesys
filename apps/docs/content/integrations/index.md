---
title: "Integrations overview"
order: 0
description: "How MCP servers, plugins, add-ons, app accounts and the browser integrate external tools and services into an organization."
---

## How the extension surfaces fit together

Harnesys has five ways to bring outside capability into an organization. They are separate layers, not competing products: an add-on can declare a connection that is backed by an app account, an add-on can contribute a skill that is installed into the organization's skills directory, and a plugin can contribute an MCP server that appears in the MCP settings alongside servers written in the organization's `mcp.json`.

| Surface | Scope | What it adds | Where it lives |
| --- | --- | --- | --- |
| [MCP servers](/integrations/mcp/) | Organization, granted per agent | Tools, resources and tool schemas from Model Context Protocol servers | `$HARNESYS_HOME/orgs/<orgId>/mcp.json`, plus installed plugins |
| [Plugins](/integrations/plugins/) | Organization, enabled per agent | Skills, commands, subagents, hooks, MCP servers, LSP servers, monitors, path entries and user config | `$HARNESYS_HOME/orgs/<orgId>/plugins/` and `plugins-data/` |
| [Add-ons](/integrations/addons/) | Host package catalog, enabled per organization | Tool packs, triggers, jobs, routes, views, transports, notification channels, sources and skills | Bundled `add-ons/` packages and `$HARNESYS_HOME/add-ons/` |
| [Apps](/integrations/apps/) | Organization | Provider applications and authorized accounts whose credentials are injected by the host | Organization database; secrets in the host secret store |
| [Browser](/integrations/browser/) | Organization settings, per-host engines | `web_search`, `fetch`, browser engines, website logins and the `browser` tool surface | `web` capability pack, browser engine directory and browser credential store |

All of these surfaces are configured from **Settings** in the desk. Among the other settings pages, the navigation places these under:

- **Agent setup**: **Skills**, **MCP**, **Add-ons**, **Plugins**, **Browser**.
- **Integrations**: **Apps**, **Secrets**.

Agents only see a subset of what an organization configures. Each agent carries an explicit allowlist for tools, packs, plugins, MCP servers and skills; capability views and error messages explain what was withheld and why. See [Capabilities](/agents/capabilities/) for the agent-side model and [Permission matrix](/reference/permissions/) for the operation-level model.

## MCP

MCP servers expose tools and resources over the Model Context Protocol. The organization file `mcp.json` holds a map of server IDs to stdio commands or HTTP/SSE URLs; installed plugins can add servers with IDs prefixed `plugin:<pluginName>:<serverId>`. Every server is organization-wide, and every agent chooses which server IDs it grants through its `mcpServers` list. Server management is also available to agents through the `mcp` tool in the `mcp` pack (`action: list`, `connect`, `check`, `toggle`, `remove`), subject to the agent having that tool and the server grant.

There is no per-project MCP file in the current server. The project-facing MCP dialogs write to the organization API; see [Project skills and MCP](/workspace/project-extensions/#project-mcp-servers). The MCP reference covers the file format, transports, tool naming, vault placeholders and the management permissions.

## Plugins

Plugins follow the Agent Plugins layout (`plugin.json` plus `mcp.json`, skills, agents, hooks) or the Claude-compatible layout (`.claude-plugin/plugin.json`, `.mcp.json`, `skills/`, `commands/`, `agents/`, `hooks/`). They are installed from a git repository, a local directory (API only) or a connected marketplace that serves `marketplace.json`. A plugin is loaded into an inventory of typed components; each component is `native`, `inert`, `blocked_by_grant` or `dropped`, and the diagnostics list explains what was ignored or failed to load.

Component execution is gated by three org-wide grant classes — `content`, `process` and `network` — while an agent's Plugins switch enables the plugin's agents, hooks and path entries for that agent. Plugin MCP servers are separate: they also need the `process` or `network` grant, a one-time approval for stdio servers, and a per-agent server grant in the agent's **MCP** tab. Plugin files live under `orgs/<orgId>/plugins/<name>` and per-plugin data under `orgs/<orgId>/plugins-data/<name>`.

## Add-ons

An add-on is a versioned package with an `addon.json` manifest and a bundled JavaScript entry. It runs as a supervised instance per organization after an administrator installs the package on the host and enables it for the organization with an explicit grant of the permissions it declares. The manifest is declarative: tool packs, triggers, jobs, workers, routes, views, connections, configuration fields, notification channels, source kinds, transports, viewers, MCP/LSP declarations and skills are all contributions with typed descriptors.

Bundled packages ship in the repository's `add-ons/` directory. Additional packages are staged from a host folder or uploaded `.zip` archive, or manually placed under `$HARNESYS_HOME/add-ons/<id>/<version>/` and registered with **Reload packages**. Package installation is host-wide; enabling, configuration, account bindings, trigger instances, jobs, permissions and data are per organization. Each add-on gets its own SQLite database at `$HARNESYS_HOME/data/orgs/<orgId>/addons/<addonId>/data.db`, a files directory and a logs directory, with an optional quota declared in the manifest.

Adding a new right to an add-on version requires fresh consent before the update installs. Optional permissions can be withheld without blocking enablement. Revoking a required permission stops a running add-on. See [Add-ons overview](/integrations/addons/) and [Bundled add-ons](/integrations/addons/catalog/).

## Apps

Apps are shared provider credentials. A provider application record stores what an OAuth client or GitHub App needs (client ID/secret, GitHub App private key, Telegram API ID/hash); an account record stores one authorized identity such as a Google account, GitHub App installation or Telegram user session. The provider modules define the available app kinds, account kinds, scopes, input fields and verification calls.

Add-ons do not store copies of provider tokens. They declare a connection in their manifest, an administrator binds one or more accounts to that connection on the add-on page, and the host resolves credentials when the add-on makes an HTTP request with `auth` or asks for account access. The flow for creating applications, connecting accounts, OAuth callbacks, public webhooks, verification, status errors and revocation is documented in [Apps and connections](/integrations/apps/).

## Browser

The `web` capability pack provides `web_search` and `fetch`, plus browser tools when a browser engine is available on the host. Organization **Settings → Browser** sets the default search provider (DuckDuckGo or a SearXNG instance), result limits, the organization default browser engine, per-host engine allowlists and website login credentials. The host can install pinned browser engines only on the local host; system browsers already present on macOS or Linux can be enabled instead. The separate `agent-browser` CLI is installed per host from the Browser settings card and supplies the `browser` command surface.

Website logins store a password in the host secret store and expose `browser_login` only to agents whose `web` pack configuration grants that credential ID. Credentialed sessions run behind a per-session egress proxy limited to the credential's allowed hosts. See [Browser and web access](/integrations/browser/).

## Choosing an extension path

Use the following distinctions when deciding where a capability belongs:

- **A remote tool server that speaks MCP**: configure it in **MCP** (or install a plugin that ships it). No package or process deployment is needed for HTTP/SSE servers; stdio servers spawn a command on the host.
- **A bundle of prompts, commands, agents, hooks, skills and MCP servers authored for Claude/Agent Plugins**: install it as a plugin.
- **A first-class integration with triggers, background jobs, settings UI, routes, custom tools, account bindings or source mounting**: use an add-on. Bundled add-ons are the reference implementations; external authoring is described in [Authoring add-ons](/integrations/addons/authoring/).
- **A credential for Google, GitHub or Telegram**: create the application and account in **Apps**, then bind the account where it is used. Add-ons select accounts through connections; agents and skills never receive raw tokens.
- **Web search, HTTP fetching or interactive browsing**: enable the `web` pack on the agent and configure engines in **Browser**.
- **A project-specific capability**: add a skill file or MCP server to the project source. Project reconciliation strips repository-local MCP configuration; MCP servers remain organization-owned. See [Project skills and MCP](/workspace/project-extensions/).
