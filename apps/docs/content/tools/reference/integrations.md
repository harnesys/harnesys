---
title: "Integration tools"
order: 11
description: "Reference for the mcp and lsp pack tools."
---

# Integration tools

This page covers the two integration packs that expose other tool systems: `mcp` (manage org-level MCP servers) and `lsp` (query configured language servers and linters). For server connection setup, transports, project `mcp.json`, auth and the MCP tool exposure rules see [MCP servers](/integrations/mcp/); for language server configuration and editor behavior see [Languages](/workspace/languages/) and [Editor](/workspace/editor/).

## `mcp`

Pack `mcp`; group `mcp`; operations `mcp_manage`; side effect `write` (`sideEffectFor`: `list` and `check` are read); default gate `ask` (the static `mcp_manage` operation is not in the allow-default set, so every action starts as `ask` unless `tool:mcp:<action>` is allowed); policy keys `tool:mcp` and `tool:mcp:<action>`. It has no settings and no skill.

Input requires `action` (`list`, `connect`, `check`, `toggle`, `remove`). Unknown/missing action returns an error listing all five valid actions. `serverId` must match `[a-zA-Z0-9][a-zA-Z0-9_-]*` for `connect`.

| Action | Inputs | Result |
| --- | --- | --- |
| `list` | optional `compact` (omit tools arrays, keep `toolCount`), `includeTools` (boolean; default true unless `compact: true`; explicit value wins), `query` (substring over `serverId` and transport), `limit` 1–200 (default 100), `offset` ≥ 0 (default 0) | `{ servers, count, total, offset, limit, nextOffset?, note }`. Servers carry config (`serverId`, `enabled`, `transport`, command/url/args/env/headers, origin, managed/plugin flags) and live connection info (`connected`, `connectedAt`, cached `tools`, runtime `error?` when a server failed to start, persisted `lastCheck { at, connected, error? }`). `connected` is live-session data, not re-probed per call; use `check` for a fresh probe. |
| `connect` | `serverId` + stdio (`command`, optional `args`, `env`) or remote (`url`, optional `type: "sse" \| "http"`, `headers`); optional `enabled` (default true) | Registers or replaces an org-level server, probes it, returns `{ serverId, connected: true, toolCount, toolNames, note }` or `{ serverId, connected: false, error }`. Missing transport: `either command (stdio) or url (http/sse) is required`. The note explains grant flow: stored at org level; the run only picks tools up next step if the agent already grants the server; use `agent_change_set changes.mcpServers`, then next run `load_tools(["<serverId>__<toolName>"])`. |
| `check` | `serverId`, optional `verbose` (full tool descriptions, expensive) | Fresh health probe; persisted as `lastCheck`; returns health with `toolCount`/`toolNames` or full `tools` with `verbose: true`. Missing serverId: `serverId must be a non-empty string`. |
| `toggle` | `serverId`, `enabled` boolean required | Enables/disables the server in org config (keeps the entry when disabled); returns health + `enabled`. Missing/invalid `enabled`: `enabled must be a boolean`. |
| `remove` | `serverId` | Deletes the entry and returns `{ removed: serverId }`. |

The tool manages org-level server definitions only. The MCP tools themselves are provided by the MCP host source (`source: "mcp:<serverId>"`), not by this pack:

- Each discovered MCP tool is registered as `<serverId>__<toolName>` (prefix from `mcpToolPrefix`, default `<serverId>__`), `group: serverId`, `operations: ['mcp']`, `description` from the server (fallback `MCP tool <name> @ <serverId>`), and `exposure: 'deferred'`.
- MCP tool names are deferred by default: load them with `load_tools({ names: ["<serverId>__<toolName>"] })` or, because the tool's group is the server id, `group:<serverId>` to load that server's tools. With an agent `tools` allowlist the MCP tool name must be listed; the server must be in the agent's `mcpServers`.
- Input schemas from the server are used as-is when they declare `type: "object"` (defaulting `additionalProperties` to `true` when absent); non-object schemas fall back to `{ type: "object", additionalProperties: true }`. draft 2020-12 schemas validate normally.
- Calling an MCP tool proxies to the server; connection/protocol errors return `{ code: "MCP_FAILED", message }` instead of throwing.
- MCP tools appear in `tools_catalog` with source `mcp:<serverId>`, exposure `deferred`, state `granted-deferred`, and in `load_tools` listings with source `mcp:<serverId>`.

## `lsp`

Pack `lsp`; group `lsp`; operations `fs.read`; side effect `read`; default gate `allow`; policy key `tool:lsp` and per-action `tool:lsp:<action>`. No settings, no skill. It provides one tool, `lsp`, with actions `diagnostics`, `definition`, `references` and `hover`.

Input: `action` (required, one of the four), `path` (string, required; relative to the run root or absolute), `line` and `character` (0-based non-negative integers; required for `definition`, `references` and `hover`, rejected for `diagnostics`). The call is gated by read file access on `path` (`resolveFileAccess`) and rejects files outside the run root. The tool description states the language server is rooted at the run root: files outside it are rejected — for a file in another project or shared source, run that project's own checker from its directory (for example `shell: cd <dir> && npx tsc --noEmit`).

Results are whatever the language-server port returns (diagnostics list with ranges/severity/message; definition/reference locations; hover content). Errors are explicit:

- `unknown action: <json>; valid actions: diagnostics, definition, references, hover. Use "diagnostics" ... or "definition" / "references" / "hover" with 0-based line and character.`
- `lsp action "<action>" requires path (string): a file path relative to the run root or absolute.`
- `lsp action "<action>" requires line and character as 0-based non-negative integers (got line ..., character ...).`

Language servers and linters are configured at organization level (or contributed by enabled plugins); the org LSP contract includes server role (`intelligence` or `lint`), command/args, `extensionToLanguage`, disabled/granted/binary status and runtime settings (`idleTimeoutMinutes` 0–240, `maxSessions` 1–32).
