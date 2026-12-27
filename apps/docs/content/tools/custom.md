---
title: "Custom and add-on tools"
order: 5
description: "How add-on tool packs and SDK tool handlers expose custom tools to agents, and how permissions and testing apply."
---

# Custom and add-on tools

Harnesys has no user-authored JavaScript tool script type in the core runtime. Custom tools come from **add-ons** as `tool-pack` contributions implemented by SDK tool handlers. The tool-pack is the agent-facing contract (name, description, schemas, effect, pack settings); the SDK handler is the code that runs inside the add-on process. Add-on installation, manifest families, permissions/consent, views and trigger machinery are covered in [Authoring add-ons](/integrations/addons/authoring/) and [Add-ons overview](/integrations/addons/).

## Add-on contributed tools

A `tool-pack` contribution is declared in `addon.json` and described by `ToolPackDescriptorSchema` (`packages/sdk/src/families/tool-pack.ts`):

```json
{
  "id": "bookmarks",
  "family": "tool-pack",
  "descriptor": {
    "name": "bookmarks",
    "title": "Bookmarks",
    "description": "Save short bookmarks and list the ones already stored.",
    "icon": "bookmark",
    "connection": "example",
    "specFields": [],
    "skills": ["usage"],
    "tools": [
      {
        "name": "add",
        "description": "Save a bookmark with a title and a URL.",
        "effect": "write",
        "idempotent": false,
        "timeoutSec": 60,
        "inputSchema": {
          "type": "object",
          "properties": { "title": { "type": "string" }, "url": { "type": "string" } },
          "required": ["title", "url"]
        },
        "outputSchema": { "type": "object" }
      }
    ]
  }
}
```

| Descriptor field | Meaning |
| --- | --- |
| `name` | Pack-local name. The registered pack name is `<addonId>.<name>`. |
| `title`, `description`, `icon` | Display metadata; descriptions are localizable (`L10n`). |
| `tools[].name` | Tool name used in the add-on call. The agent-facing name is `<pack>_<tool>`, with every character outside `[a-zA-Z0-9_]` replaced by `_` (`exposedToolName`). |
| `tools[].description` | Model-facing description (localizable). |
| `tools[].inputSchema` | JSON Schema subset (`type`, `properties`, `required`, `additionalProperties`, `items`, `enum`, `const`, numeric/string/array limits, `oneOf`/`anyOf`, local `$defs`/`$ref`). The subset forbids external `$ref`, depth over 8, and schemas over 64 KiB; invalid schemas fail manifest validation with a path. |
| `tools[].outputSchema` | Optional output schema in the same subset. The host validates each returned output against it and fails the call with `invalid_response` when it does not match. |
| `tools[].effect` | `read`, `write` or `destructive`. It maps directly to the tool's `sideEffect`, so `read` defaults to an `allow` gate and `write`/`destructive` default to `ask`; the add-on cannot lower the host's policy. |
| `tools[].idempotent` | Declares whether retrying the tool is safe. It is carried as metadata on the host tool definition; the host does not retry failed tool calls automatically. |
| `tools[].timeoutSec` | Per-call timeout in seconds; the host uses `timeoutSec * 1000`, default 60,000 ms, capped at 600,000 ms. |
| `tools[].maxResultKb` | Maximum serialized tool result size in KiB; default 256. Larger results fail the call with `invalid_response`. |
| `connection` | Optional connection id from `manifest.connections`; must exist. |
| `specFields` | Optional per-assignment settings fields; `hasSettings` is true when non-empty. |
| `skills` | Optional content contribution ids in the same add-on; each host skill is embedded with the pack and delivered to the agent independently of its skill allowlist. |

At activation the host registers one pack per tool-pack contribution and exposes its tools as `{ name: '<pack>_<tool>', description, input: inputSchema, outputSchema?, sideEffect: effect, idempotent?, execute }` (`ToolPackFamilyModule.buildTool` in `apps/server/src/app/infra/addons/families/tool-pack/tool-pack.family.ts`). `execute` calls the add-on's `tools.call` host method with `{ pack, tool, input }`, the calling agent/thread principals from the host tool scope, and the timeout above. On return the server validates `output` against `outputSchema` when declared and enforces the serialized result cap `maxResultKb` (default 256 KiB); a schema mismatch or oversized result fails with `invalid_response`. The call result is `{ output }` returned to the harness as the tool result.

Tool names share one flat namespace per model call across core packs and add-on packs. Activation is rejected if a pack exposes the same `<pack>_<tool>` twice (`duplicate_tool_name`) or if another pack already exposes that name (`tool_name_taken`). The add-on id stays out of the agent-facing tool name; the pack registration keeps the globally unique `<addonId>.<pack>` name.

The add-on's model tools are not the same thing as an add-on's trigger tools: trigger instances are operated through the core `automations` pack driven by descriptor `configFields` and `descriptor.actions`; the add-on's `tools` handler is for `tool-pack` tools.

## SDK tools

`defineAddon({ tools })` maps tool names to `ToolHandler` functions (`packages/sdk/src/define-addon.ts`):

```ts
import { defineAddon, startAddonProcess, AddonError } from '@harnesys/sdk';
import { add, list } from './tools.ts';

export const addon = defineAddon({
  tools: { add, list },
  routes: {},
});
```

Each handler receives `(input, ctx)` and returns a JSON-serializable value (or a promise). The runtime's `tools.call` dispatch looks up `definition.tools[toolName]`, calls the handler with `params.input`, and wraps the return value as `{ output }`. A missing handler fails the call; errors should be thrown as `AddonError` (`invalid_params`, `not_found`, `conflict`, `rate_limited`, `account_failed`, `unavailable`, `internal`), which the host maps to a JSON-RPC code rather than leaking raw text. `defineAddon` derives the handler list (including `tools.call` when `tools` is non-empty); every declared tool contribution needs a matching handler key or activation fails the handshake with `incompatible_handlers`, and a handler without a contribution is never called.

Handlers reach the outside world only through `ctx` (`AddonContext`): `ctx.db` (per-org SQLite with read-only schema access and SQL guard), `ctx.config`, `ctx.secrets`, `ctx.http` (host egress allowlist, auth injection), `ctx.files`, `ctx.accounts`, `ctx.bindings`, `ctx.runs`, `ctx.threads`, `ctx.agents`, `ctx.usage`, `ctx.skills`, `ctx.triggers`, `ctx.workers`, `ctx.approvals`, `ctx.log`, `ctx.progress`, `ctx.events` and `ctx.org`. Every call is permission-checked on the server against the add-on's granted permissions; a permission not granted is `permission_denied`. There is no ambient filesystem, network or shell access. See [Context and permissions](/integrations/addons/authoring/) for the service/permission matrix and consent flow.

As an example, the `create-addon` template (`packages/create-addon/template`) defines a `bookmarks` pack with `add` (`effect: "write"`) and `list` (`effect: "read"`) tools whose `addon.json` tool names match the keys of `defineAddon({ tools: { add, list } })`; the template spec checks manifest/definition parity and calls both tools through the fake host.

## Permissions

Tool access and add-on access are separate layers:

- **Agent tool policy** — the exposed tool name (`bookmarks_add`) is a normal tool with a default gate derived from `effect`. Owners can set `tool:bookmarks_add: allow|ask|deny` (and `tool:bookmarks_add:<action>` if the schema has a flat `action`) in the agent's permission map or via `agents_create`/`agent_change_set`. The add-on cannot override that policy.
- **Pack grant and settings** — the pack must be granted to the agent (agent `packs` map, via UI **Capabilities → Tools** or agent tools), and its `specFields` settings are stored per assignment. `tools_catalog` shows the pack's tools under source `pack:<addonId>.<pack>`; the Tools tab card shows the pack title with the add-on as context.
- **Add-on platform permissions** — the add-on process itself must be enabled with the manifest permissions it declares (§ consent). The tool-pack tool's `tools.call` handler is not gated by a manifest permission of its own, but every `ctx.*` host service call inside the handler is. The project UI shows declared permissions with risk/optional badges and lets owners edit grants; revoking a mandatory permission stops the add-on.
- **Hardening boundary** — the tool-pack layer sets `sideEffect` from `effect` and does not add a tool `gate` of its own; path access, shell rules and approval gates are not automatically inherited by add-on tools. If a custom tool touches user files or network, implement those checks in the handler (or call a host service whose permission scopes them) and document the side effect honestly in the descriptor.

## Testing

Use `@harnesys/sdk/testing`:

- `createFakeHost({ definition, manifest, config, secrets, accounts, http, files, grants })` loads the addon definition and manifest, provides fake host services with permission checks, and exposes `host.callTool(pack, tool, input)`, `host.deliver(method, params)`, `host.service(...)`, `host.logs` and `host.close()`. The fake host validates tool inputs against the descriptor's `inputSchema` before calling the handler, validates returned output against `outputSchema` when present and enforces `maxResultKb` (default 256 KiB), mirroring the tool-pack contract; invalid input throws `AddonError('invalid_params')`, invalid or oversized output `AddonError('invalid_response')`.
- `validateManifest(raw)` / `parseAddonManifest(raw)` verify schema versions, `tool-pack` descriptors, `skills`/content ids and `connection` ids; `toolPackManifest([...])` and `validManifest()` in `packages/sdk/src/testing/fixtures.ts` build manifests for focused tests.
- Template specs (`packages/create-addon/template/src/index.spec.ts`) check that `addon.handlers` contains `tools.call`, that `defineAddon.tools` keys equal the manifest's tool names, and that write/read tools round-trip through the fake database.
- For the harness side, add a pack-level `*.spec.ts` asserting `meta.tools` names, `effect`-derived defaults, exposed names and collisions. The server's `ToolPackFamilyModule` tests cover `duplicate_tool_name` and `tool_name_taken`.
