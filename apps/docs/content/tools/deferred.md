---
title: "Deferred tools"
order: 3
description: "How deferred tool exposure, load_tools, run-scoped loading and prompt caching work."
---

# Deferred tools

Every tool has an exposure of `direct` or `deferred` (`ToolDefinition.exposure`, default `direct`). Direct tools appear in the model call's tool list and schema payload immediately. Deferred tools remain granted and callable in principle, but their schemas are not sent to the model until the model asks for them with `load_tools`; the run prompt only tells the model how many deferred tools are pending and where they come from. This keeps large catalogs — MCP servers, add-on packs, optional admin surfaces — out of every prompt until needed.

## `load_tools`

`load_tools` is a host service tool injected into the run when `core` is enabled or when the resolved tool set contains at least one deferred tool (`grantCoreServices` in `packages/harnesys/src/application/capability-set.ts`). It has `sideEffect: 'read'`, `revealsTools: true`, and is exempt from the agent `tools` allowlist. It has two modes, and mixing them is rejected with `filters apply to listing only: omit names or drop query/exposure/state/source/group/limit/offset`:

**Loading** — pass `names`: exact tool names or `group:<name>` aliases (for example `group:org-admin`, `group:workflows`). Up to 16 entries. The result contains:

```json
{
  "loaded": ["browser"],
  "unknown": [],
  "tools": [{ "name": "browser", "description": "...", "input": { } }]
}
```

Unknown names and groups return nearest registered matches in `suggestions`. Names withheld for this run (owner-disabled, not granted, runtime-unavailable, permission-denied, misconfigured or deferred at the boundary) come back in `unavailable` with per-name `unavailableReasons`, and the result adds a `hint`; the model is told not to retry or work around withheld tools. A successfully loaded name is recorded in `state.loadedTools` by the runtime (`revealsTools` handling in `tool-approve.ts`) and stays visible for the rest of the run. `load_tools` can also `discover` host/MCP tools that are not yet in the registry.

**Listing** — with no `names` (or an empty array), `load_tools` returns this run's tool view as a budgeted page sorted by name:

```json
{
  "filters": {},
  "count": 12,
  "total": 12,
  "offset": 0,
  "tools": [
    { "name": "browser", "exposure": "deferred", "state": "granted-deferred", "source": "pack:web", "group": "browser" }
  ]
}
```

Each row has `name`, `exposure`, `state`, optional `source`, `group`, `loaded: true`, and `reason`. `detail: true` adds descriptions; pages include `nextOffset` and a `note` when more rows remain. By default the listing returns only granted deferred tools not yet loaded (`exposure: "deferred"`). Filters:

- `query` — case-insensitive substring of name or description.
- `exposure` — `deferred` (default), `direct` (direct rows plus loaded rows), `none` (rows with no granted exposure — each with a reason) or `all`.
- `state` — one tool state (`available`, `granted-deferred`, `denied(override)`, `mcp-unavailable`, `owner-disabled`, `not-granted`, `permission-denied`, `runtime-unavailable`, `misconfigured`) or `all`.
- `source` — exact source such as `host`, `pack:core`, `pack:<name>`, `mcp:<server>`.
- `group` — exact `ToolDefinition.group`.
- `limit` (1–500, default 100) and `offset` (default 0). Rows are also bounded by the tool output budget, so a page may end before `limit`.

A tool that was never granted still appears in `exposure: "none"` with a `reason` explaining which layer withheld it: mode exclusion (`excluded by mode "<id>": ... — the new toolset applies from the next run`), agent tools allowlist, `disallowedTools`, pack `disabledTools`, collision (`collides with <other>`), or the generic availability reason. Calling a deferred tool without loading it first fails with `tool not found <name>: it is deferred, not missing. Call load_tools with the exact name first, then call it.`

## Deferred by default

Only explicit metadata and overrides defer tools:

- **MCP tools** are created with `exposure: 'deferred'` (`create-mcp-tool.ts`), named `<serverId>__<toolName>` with group `<serverId>` and operations `['mcp']`. An agent using an MCP tool calls `load_tools({ names: ["<serverId>__<name>"] })` first; with an agent `tools` allowlist the MCP tool name must also be in that list and the server must be in `mcpServers`.
- **Modes** — when a mode does not define a `tools` allowlist, its `packs` preload marks tools from granted packs not in the preload as deferred (`mode:<id> preload`), and a mode's `exposureDefault: "deferred"` defers every tool except tools from preloaded packs. When a mode defines a `tools` allowlist, tools outside it are removed rather than deferred and `exposureDefault` applies without a preload exception. Mode `exposure` overrides individual tools; modes also have `disabledTools`, which removes tools entirely rather than deferring them.
- **Agent exposure policy** — `agent.exposureDefault: "deferred"` defers all resolved tools; `agent.exposure: { toolName: "direct" | "deferred" }` overrides individual tools. The project UI exposes this as the **Deferred On / Deferred Off** toggle on each tool row in **Capabilities → Tools**.
- **Pack overrides** — a pack assignment `{ exposure: { toolName: "deferred" } }` sets per-tool exposure; `disabledTools` removes a tool from that pack's output instead.

A tool's registration `exposure` is the baseline; agent, pack and mode exposures are layered on top by `applySourceOverrides`, `applyAgentExposure` and `applyMode`. Tools excluded by `deniedTools`, allowlist, sandbox or the workflow step tool policy are removed or denied rather than deferred. `tools_catalog` shows deferred pack tools with `exposure: "deferred"` and state `granted-deferred`; the run's actual loadable set comes from `load_tools`, not `tools_catalog`.

## Enabling and allowlists

Like every tool, a deferred tool must be granted by a pack, host, MCP server grant or mode before `load_tools` can see it. Deferral changes when the schema is sent to the model, not whether the tool is allowed:

- `core`, `files` and `shell` are normal packs; their tools are direct unless overridden.
- `scope: "agent"` in `tools_catalog`, `agents_get` grants and the Tools UI show each tool's stored `exposure` and state, including `granted-deferred`.
- `load_tools` itself is injected when needed and remains available even if the agent's `tools` allowlist is empty (`[]`), because core services are allowlist-exempt. `load_tools` is also injected when `core` is on, even with no deferred tools.
- A mode that removes `load_tools` is not possible through the allowlist because it is a core service; `modes_list` is also exempt from mode tool allowlists.

## Prompt caching impact

The provider prompt cache key is computed in `promptCacheKeyOf` (`packages/harnesys/src/application/llm-cache-key.ts`) from the agent id, driver, model, the assembled system prompt (which includes the capability list, pack instructions, guidance and runtime sections), the sorted visible tool names with their descriptions and input schemas (`toolSetDigest`), and the optional output schema. Dynamic notes, history and runtime values are excluded on purpose.

Deferred tools affect this key in three ways:

1. **Smaller stable prefix** — deferred schemas and descriptions are absent from the wire tool set and from the capability list, so the token cost of the cached prefix is lower while those tools are unloaded.
2. **Loading changes the tool set** — after `load_tools` loads a name, `state.loadedTools` changes the resolved tool list for every subsequent model call in that run. The sorted tool names/schemas, the capability list, the deferred summary note and prompt guidance all change, so the next call has a new `toolSetDigest` and `promptCacheKey` and cannot reuse the earlier cache entry. Loading tools in a stable order and load-at-start patterns limits the number of distinct prefixes.
3. **Guidance follows visibility** — `resolvePromptGuidance` includes a tool's `guidance` only while that tool is present in `toolNames`. A deferred tool contributes no guidance section until loaded, so guidance text and the system prompt change together with the tool set. `formatDeferredSummary` emits only a count and per-source breakdown (never deferred tool names), so the summary stays identical regardless of which deferred tools are pending.

Loaded tools are stored per run in `state.loadedTools`; a new run starts with none loaded and must load again. `model.stats` records `deferredPending`, `promptCacheKey` and `toolSetDigest`, and the request plan reports tool sections under `tools.<group>` and the deferred summary under `tools.deferred`.
