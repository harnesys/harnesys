---
title: "MCP servers"
order: 1
description: "Organization MCP configuration, transports, tool exposure, vault placeholders, plugin servers and per-agent server grants."
---

## Org MCP

MCP is configured once per organization. The configuration file is `$HARNESYS_HOME/orgs/<orgId>/mcp.json`; its schema is an object with an `mcpServers` map:

```json
{
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/workspace"]
    },
    "docs": {
      "url": "https://mcp.example.com/mcp",
      "headers": { "Authorization": "Bearer ${secret:mcp_docs_token}" }
    },
    "legacy": {
      "url": "https://mcp.example.com/sse",
      "type": "sse",
      "enabled": false
    }
  }
}
```

Every entry resolves to one of two transport shapes:

- **stdio**: `command` required, optional `args` string array and `env` string-to-string map.
- **HTTP or SSE**: `url` required; `"type": "sse"` selects SSE, otherwise HTTP; optional `headers` string-to-string map.

`enabled: false` keeps the entry in the file but stops it from launching; all other fields can be omitted for a disabled entry. The host parses only the fields above and drops unknown keys when it reads and rewrites the file; a health probe persists `lastCheck` `{ at, connected, error? }` on the entry. Invalid JSON fails with `Invalid JSON in <path>: …`; a schema violation fails with `Invalid mcp.json: …`.

In the UI, open organization **Settings → Agent setup → MCP**. The page lists every server with its transport, enabled state, live connection state, tool count, origin chip for plugin servers and any blocked diagnostic. The actions are:

- **Reload** calls `POST /api/orgs/:orgId/mcp/reload`: invalidates the plugin runtime, restarts MCP for the organization and returns the refreshed config view.
- **Add server** opens a dialog with **Form** and **JSON** tabs. Form fields are server ID (`Letters, digits, ., _, -`; the stored regex is `^[a-zA-Z0-9][a-zA-Z0-9._-]*$`), enabled switch, transport `stdio` / `http` / `sse`, a required command for stdio with newline-separated arguments and `KEY=value` environment lines, or a required URL for HTTP/SSE with `Key: value` header lines. The JSON tab accepts one server object (`serverId` plus fields, or `command`/`url`) or an object with one `mcpServers` entry; multiple entries are rejected with "add them one by one". In the JSON tab `type: "streamable-http"` is accepted as HTTP, `command` alone infers stdio, and `url` alone infers HTTP.
- Editing an existing server locks the server ID. Saving calls upsert, which immediately invalidates the runtime and reports the current live state. Deleting removes the entry from `mcp.json`.
- Each row shows **Stop**/**Start** toggling the entry's `enabled` field (or the plugin server's user-disabled state), **Restart** to restart the MCP pool for the organization, and **Approve** for plugin stdio servers waiting for one-time approval. Expanding a row shows the configured connection, live tools and resources; connection values hide secret values in headers/env only by key list (the expanded view lists env/header names, not values).

Organization entries are stored by `OrgMcpJsonAdapter`; plugin-origin entries appear in the same list but come from installed plugin components. An organization server ID cannot start with `plugin:` — the API rejects upsert and delete for IDs reserved to plugins. Disabling a plugin server writes a user-disabled record in `plugin_server_state`; stopping an organization server sets `enabled: false` in `mcp.json`.

## Project MCP

There is no per-project MCP configuration layer. The project-side helper functions used by project pages (`listProjectMcpConfig`, `upsertProjectMcpServer`, `setProjectMcpServerState`, `restartProjectMcpServer`) resolve the project's organization and call `/api/orgs/:orgId/mcp`; the write goes to the organization file and repository-local `.harnesys/mcp.json` is not loaded. This is also documented in [Project skills and MCP](/workspace/project-extensions/).

The effective scope of a server is narrowed per agent instead. An agent's `mcpServers` array is an allowlist of server IDs; a server's tools are unavailable to an agent that does not list its ID. Plugin-provided servers use the ID `plugin:<pluginName>:<serverId>` and are toggled in the agent's **MCP** tab grouped under the plugin, with direct servers in the **Direct** group. The same tab shows the live tool count and reasons a server is offline or disabled.

## mcp.json format

The complete supported file structure is:

| Field | Required | Meaning |
| --- | --- | --- |
| `mcpServers` | yes | Object keyed by server ID; each value is one server entry |
| `command` | stdio | Executable to launch |
| `args` | no | String array passed to the command |
| `env` | no | String-to-string environment variables |
| `url` | HTTP/SSE | Server endpoint URL |
| `type` | no | `sse` for SSE; any other value is treated as HTTP |
| `headers` | no | String-to-string request headers |
| `enabled` | no | `false` stops launch and clears tools; defaults to enabled |
| `lastCheck` | no | Host-written `{ at, connected, error? }` from the last health probe |

The add-on MCP tool (`mcp` action `connect`) writes entries at organization level too. It accepts `serverId` matching `^[a-zA-Z0-9][a-zA-Z0-9_-]*$`, `command` or `url`, and optional `args`, `env`, `type` (`sse` or `http`), `headers`, `enabled`. `connect` only stores enabled servers (`enabled: false` is rejected with a message to use `toggle`) and probes the server before storing it; a broken entry is rejected and nothing is stored. An existing entry can be replaced by connecting the same ID again. `check` performs a fresh probe and persists `lastCheck`; `list` returns configured servers with tool names/descriptions (unless `compact: true` or `includeTools: false`), cached connection state with `connectedAt` (not re-probed), and `lastCheck`. `toggle` enables or disables an entry; `remove` deletes it. The tool requires the agent to have the `mcp` tool; it is never filtered by the agent's `mcpServers` allowlist (the management call itself is in the `mcp` pack, while server tools are filtered by `mcpServers`).

Server IDs are used in tool prefixes. Tool collisions between two servers are rejected when the second server loads: each server's exposed tools are `<serverId>__<toolName>`, plus `<serverId>__list_resources` and `<serverId>__read_resource` for resources. Plugin servers override the prefix to `mcp__plugin_<sanitizedPluginName>_<sanitizedServerId>__<toolName>` so that plugin namespaces cannot collide with organization server IDs. Agents call MCP tools by loading them with `load_tools` using the exact prefixed name; the list is visible in the MCP settings expansion, the agent capability view and `mcp` action `list`. MCP tools are deferred in the tool registry, not injected directly.

## Transports

- **stdio** launches the configured command as a child process on the host, with the configured `env` merged into its environment. A stdio server inside a plugin must be approved once by an organization administrator; the approval is stored per plugin and server ID. Its plugin `cwd` may only point inside the plugin root or plugin data directory (`${PLUGIN_ROOT}` / `${PLUGIN_DATA}`), and path escapes become diagnostics instead of launching.
- **HTTP** connects to a streamable HTTP endpoint at `url`. Plugin-origin HTTP/SSE servers require the `network` grant class.
- **SSE** connects to the legacy Server-Sent Events endpoint, selected by `"type": "sse"` in `mcp.json` or `type: 'sse'` when connecting through the `mcp` tool or UI.

A server is either connected and listed with its tools or listed as disconnected with `connected: false` and its current runtime `error` (start, transport, collision, or missing vault key); the same failure is recorded in the host log (`MCP server <id> failed to start`). The MCP settings page shows `connected` and `error` from the live runtime and `lastCheck` from the most recent health probe; `lastCheck.error` is the most recent probe failure reason. The `check` action resolves vault placeholders and reports `vault key "<key>" not found for server <id>` when a referenced secret is missing; plugin-origin servers with missing vault keys are skipped by the plugin runtime with an `mcp_vault_key_missing` diagnostic and a live `error`.

## Auth and secrets

Organization `mcp.json` is plain JSON. Any string value (`command`, `url`, `args`, `env` values, `headers` values) may contain vault placeholders in either form `${secret:key}` or `${var:key}`. Before MCP servers load, the host resolves each placeholder against the organization vault: the placeholder's full vault key `secret:<key>` or `var:<key>` is passed to the secret store. A value can mix literals and multiple placeholders.

If a key is missing, that server is skipped from the runtime and a warning names the server, field and key; the rest of the configuration still loads. A broken placeholder does not stop unrelated servers. UI and `mcp` tool `connect` accept literal values; for secrets prefer placeholders in `mcp.json` (and store the key in **Settings → Integrations → Secrets**) because `list` and the settings expansion expose header/env keys and may expose values that were entered literally. The `mcp` tool `check` uses the same resolver, so a missing key is reported in its error rather than stored as a successful probe. See [Vault](/security/vault/) for secret storage.

Plugin-provided servers substitute `${user_config.KEY}` references from the plugin's saved options; sensitive plugin option values are stored in the vault under `plugin:<name>:<key>` and masked in plugin summaries. Plugin server configs and expanded plugin user config are merged into the runtime MCP map, not written back to the organization's `mcp.json`.

## Tool exposure

MCP runtime behavior:

1. Enabled servers from `mcp.json` and native plugin servers are connected at organization runtime start (or after invalidation). Disabled entries are not launched.
2. On successful connection, the server's tools are wrapped as deferred tools with the server ID as the tool group and the prefix described above. The wrappers accept the server's input schema, force `additionalProperties: true` when the schema has no `additionalProperties`, and pass calls to the live connection. Failures come back as `MCP_FAILED` or `MCP_RESOURCES_FAILED` result codes with the underlying message.
3. An agent receives server tools only if the server ID is in its `mcpServers` allowlist. The tool registry subtracts tools whose group is not allowlisted for MCP operations; `load_tools` can list and fetch them by exact name. `tools_catalog` and capability explanations report MCP sources as `mcp:<serverId>` and withheld tools as `server not in agent mcpServers` or `mcp-unavailable`.
4. Per-agent tool policy and mode restrictions still apply after the server allowlist. A `tool:<name>` permission rule set to `deny` blocks an MCP tool even when the server is granted. Hooks can call an MCP tool only when the handler's addressed server is granted to the agent.

MCP servers can expose resources as well as tools. When a server supports resource listing, the settings expansion shows resources and the runtime adds `<prefix>list_resources` and `<prefix>read_resource` tools; servers that do not support resources fail those calls with `MCP_RESOURCES_FAILED`.

## Server management permissions

There are two distinct permission layers:

- **Organization configuration management.** The **MCP** settings page and `/api/orgs/:orgId/mcp` routes require `OrgAccessGuard` (organization membership); mutations require `org.update` (`OrgUpdateGuard`). They are not project-scoped and do not accept repository files. The UI is shown in organization settings; server changes apply to every agent in the organization. Changing `mcp.json` directly requires write access to the host filesystem and is picked up by **Reload** (or a single server restart).
- **Agent tool access.** `mcpServers` on an agent is managed like other capability fields: through the agent editor's **Capabilities → MCP** tab, through `agent_change_set` (`changes.mcpServers`), or through agent creation/update tools where `mcpServers` is accepted for top-level agents. A self-change by an agent that expands its own grants requires self-administration and/or owner approval according to the agent change-set rules; ordinary owner edits from the UI apply from the next run. A server grant alone gives an agent no owner permission to call `mcp` management actions unless the `mcp` pack/tool is also granted.

Plugin MCP servers add one more gate before the agent grant: the plugin must be installed and have the required grant class (`process` for stdio, `network` for HTTP/SSE), a stdio server must have a one-time server approval (the **Approve** action in MCP or Plugins), and the plugin must still be enabled for the agent (`enabledPlugins`) for plugin hooks/agents; the MCP server itself is toggled per agent through the server ID in the **MCP** tab. Approving a stdio plugin server only clears server approval; it does not grant a missing class or an agent server grant. The source of truth for live server state is the organization runtime; server management through the `mcp` tool is audited as an add-on tool call and can be denied by its agent tool policy like any other tool.
