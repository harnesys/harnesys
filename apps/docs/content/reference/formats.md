---
title: "File formats"
order: 4
description: "Schemas and examples for SKILL.md, MCP configuration, plugin manifests, add-on manifests, agent graph JSON, board templates, and board rule scripts."
---

# File formats

All formats below are defined by Zod schemas in `packages/harnesys`, `packages/contracts`, or `@harnesys/sdk` and validated when read or saved. Feature guides live in [Skills](/skills/authoring/), [MCP servers](/integrations/mcp/), [Plugins](/integrations/plugins/), [Add-ons](/integrations/addons/authoring/), and [Boards](/work/boards/).

## SKILL.md

A skill is a directory containing `SKILL.md` plus optional supporting files. `SKILL.md` starts with YAML frontmatter and has a non-empty Markdown instruction body (`parseSkillFile`).

| Frontmatter key | Required | Type | Notes |
| --- | --- | --- | --- |
| `name` | yes | non-empty string | Kebab-case when created through org skill APIs (`^[a-z0-9][a-z0-9-]*$`) |
| `description` | yes | non-empty string | Shown in skill lists |
| `when_to_use` (or `whenToUse`) | no | string | Trigger guidance used for discovery |
| `disable-model-invocation` (or `disableModelInvocation`) | no | boolean | Defaults false; non-boolean fails parse |

```markdown
---
name: release-notes
description: Draft release notes from merged changes.
when_to_use: When asked to summarize commits or prepare a release.
disable-model-invocation: false
---

# Release notes
List user-visible changes grouped by feature, fix, and chore.
```

Lint rules (`lintSkill`): body max 64,000 characters (warning above 20,000); `when_to_use` max 500 characters (recommended ≤ 280, vague values warn); empty description/body are errors; warnings flag injection-like patterns (ignore previous instructions, system prompt extraction, secret exfiltration, `curl`/`wget` piped to shell, approval bypass, `<script>`). Org skill creation requires `whenToUse`; personal skills (`scope: "personal"`, stored per user under `<HARNESYS_HOME>/orgs/<orgId>/users/<userId>/skills/`) use the same SKILL.md contract and lint rules but have no proposals or version history; add-on skill directories allow up to 32 supporting files, 256 KiB per file and 1 MiB total. Creation endpoints for org and personal skills accept optional supporting `files: [{ path, content }]` written next to `SKILL.md`; updates replace supporting files with the full supplied list. See [Skill authoring](/skills/authoring/).

## mcp.json

### Org MCP configuration

`<HARNESYS_HOME>/orgs/<orgId>/mcp.json` is `{ "mcpServers": { "<serverId>": entry } }`. Each entry has `command` (stdio) or `url` (remote), optional `args`, `env`, `type`, `headers`, `enabled`, and the host-maintained `lastCheck` (`{ at, connected, error? }`). `enabled: false` entries may omit command/url; otherwise an entry requires `command` or `url`. Transport is inferred as `stdio` when `command` is present, `sse` when `type === "sse"`, otherwise `http`. Runtime start and vault-resolution errors are returned as live `error` fields by `/orgs/:orgId/mcp` and `/config`; they are not written into `mcp.json`.

```json
{
  "mcpServers": {
    "filesystem": { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-filesystem", "/srv"] },
    "docs": { "url": "https://mcp.example.com/sse", "type": "sse", "headers": { "Authorization": "Bearer …" } }
  }
}
```

Validation errors surface as `McpValidationException` (`Invalid mcp.json: …` or `stdio transport requires command` / `<transport> transport requires url`). The REST API upserts a server with `{ transport: "stdio" | "http" | "sse", enabled?, command?, args?, env?, url?, headers? }`.

### Plugin MCP files

Plugins can contribute servers in two formats, detected by root manifest:

- **Agent Plugins** (`plugin.json` present): `mcp.json` with optional `$schema` `https://agent-plugins.org/schemas/1.0.0/mcp.schema.json` and `mcpServers.<key>` entries of `type: "stdio"` (`command` bare executable or `./relative`, `args`, `env`, `cwd`), `"streamable-http"`, or `"sse"` (`url`, `headers`). Unknown fields are rejected; `env` cannot contain `PLUGIN_ROOT`/`PLUGIN_DATA`; variables `${PLUGIN_ROOT}`, `${PLUGIN_DATA}`, and `${user_config.*}` are expanded (not allowed in headers).
- **Claude-compatible** (`.claude-plugin/plugin.json` present): `.mcp.json` is either a name → config map or `{ "mcpServers": { … } }`; entries accept `command`, `args`, `env`, `cwd`, `url`, `headers`, `type`/`transport` (`sse`, `streamable-http`, `http`, or stdio when `command` is set).

## Plugin manifest

Two manifests are recognized by `load-plugin`:

**Agent Plugins `plugin.json`:** `$schema` must be `https://agent-plugins.org/schemas/1.0.0/plugin.schema.json` when present. Top-level keys: `$schema`, `name`, `version`, `description`, `author`, `homepage`, `repository`, `license`, `keywords`, `extensions`. Unknown keys are warnings; schema violations are errors. Default component discovery uses `skills/<name>/SKILL.md` (also root `SKILL.md`), `mcp.json`, plus the extensions namespace.

**Claude-compatible `.claude-plugin/plugin.json`:** known keys are `$schema`, `name`, `version`, `description`, `author`, `homepage`, `repository`, `license`, `keywords`, `dependencies`, `hooks`, `commands`, `agents`, `skills`, `outputStyles`, `workflows`, `themes`, `channels`, `mcpServers`, `lspServers`, `monitors`, `settings`, `userConfig`, `defaultEnabled`, `experimental`. Path override keys (`skills`, `commands`, `agents`, `hooks`, `mcpServers`, `lspServers`, `outputStyles`, `workflows`) accept a path string, string array, or object map; components are discovered from their conventional directories when not overridden. Marketplaces use `.claude-plugin/marketplace.json` or root `marketplace.json`.

```json
{
  "name": "example-plugin",
  "version": "1.0.0",
  "description": "Adds project checks",
  "userConfig": { "mode": { "type": "string", "title": "Mode" } },
  "skills": "./skills",
  "mcpServers": "./mcp.json"
}
```

The example above is Claude-compatible `.claude-plugin/plugin.json`; an Agent Plugins `plugin.json` contains only its identity/metadata keys and `extensions`. See [Plugins](/integrations/plugins/) for installation sources, grants, diagnostics, and per-agent enablement.

## Add-on manifest

Every add-on has `addon.json` validated by `AddonManifestSchema` and `validateManifest`.

| Field | Requirement |
| --- | --- |
| `id` | `^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$` (`<publisher>.<name>`) |
| `version` | Semver `^\d+\.\d+\.\d+$` |
| `platform` | Positive integer; host supports major `1`; other majors fail compatibility (`platform_unsupported:<n>`) |
| `title`, `description` | L10n: string or `{ "<locale>": "text" }` map; `%key%` placeholders resolved from l10n files |
| `icon`, `color`, `homepage`, `license` | Optional; icon is a Lucide name or bundled `assets/*.svg`; color `#RRGGBB` |
| `runtime` | `{ "entry": "dist/index.js", "profile": "trusted" \| "restricted" }` |
| `activation` | `"lazy"` or `"resident"`; `resident` requires the `lifecycle.resident` permission |
| `permissions` | Array of `{ id, scope?, reason, optional? }`; ids must be known `KNOWN_PERMISSION_IDS` |
| `connections` | Array of `{ id, label, accountKinds[], scopes?, cardinality: "one" \| "many", optional? }` |
| `data` | Optional `{ "migrations": "<dir>", "quotaMb"?: positive int }` |
| `features` | Optional string array; unknown features fail compatibility (`feature_missing:<name>`) |
| `contributions` | Array of `{ id: kebab-slug, family, v?, optional?, descriptor }` |

```json
{
  "id": "harnesys.notify-webhook",
  "version": "1.1.0",
  "platform": 1,
  "title": "Webhook notifications",
  "description": "Delivers notifications to an outbound HTTP endpoint.",
  "runtime": { "entry": "dist/index.js", "profile": "trusted" },
  "activation": "lazy",
  "connections": [],
  "permissions": [{ "id": "http.fetch", "reason": "deliver notifications to user-configured URLs" }],
  "contributions": [
    { "id": "webhook", "family": "notification", "descriptor": { "kind": "webhook", "title": "Webhook" } }
  ]
}
```

Known contribution families (`packages/sdk/src/families/registry.ts`): `tool-pack`, `trigger`, `event`, `job`, `worker`, `route`, `transport`, `hook`, `notification`, `content`, `config`, `view`, `source-kind`, `mcp`, `lsp`, `viewer`, `dashboard`. Validation reports `unknown_family` (error unless `optional: true`), `duplicate_contribution_id`, `duplicate_id` for entity ids (`id`/`name`/`kind`/`provider` in families with uniqueness), `descriptor_schema` errors, `unknown_connection` references, and `unknown_permission`. Manifest descriptor size is capped at 256 KiB. See [Add-on authoring](/integrations/addons/authoring/).

## Agent graph JSON

`config.graphJson` stores the executable graph:

```json
{
  "nodes": {
    "start": { "type": "core:start" },
    "think": { "type": "llm:generate", "prompt": "main", "messages": "$state.messages", "model": { "provider": "openai", "model": "gpt-5" } },
    "act": { "type": "tool:call", "calls": "$output.toolCalls", "concurrency": "parallel" },
    "end": { "type": "core:end" }
  },
  "edges": [
    { "from": "start", "to": "think" },
    { "from": "think", "to": "act", "when": "$output.finishReason = \"tool-calls\"" },
    { "from": "think", "to": "end" },
    { "from": "act", "to": "think" }
  ],
  "primary": "think"
}
```

- `nodes` is a map of node id → node; node `type` is one of `core:start`, `core:end` (`output?`), `llm:generate` (`model?`, `prompt`, `messages?`, `tools?`, `output?` JSON Schema), `tool:call` (fixed `name` + `args`, or batch `calls` + `concurrency` + optional `barrier`/`approve`), `control:assign` (`patch`), `control:route` (`routes`, optional `prompt`/`model`/`minConfidence`/`onError`), `control:spawn` (`calls`), `control:map` (`items`, `enter`, `body[]`, `concurrency`, `barrier?`, `timeoutMs?`, `onTimeout?`, `instruction?`, `maxTokensPerItem?`), `control:yield` (`value?`), `control:goto` (`target`), `control:interrupt` (`reason`, `resumeSchema`), `control:wait` (`delayMs?`, `untilMs?`, `awaitKey?`, `timeoutMs?`, `onTimeout?`, `reason?`, `resumeSchema?`), `control:handoff` (`agentId`, `input`), or `custom:<name>` (`config?`).
- `edges` are `{ from, to, when? }`; `when` is an expression evaluated against `$input`, `$output`, `$state`, `$slots`, etc. Edges without `when` always match.
- `primary` names the default `llm:generate` node used by chat and model projections; the agent's reported primary model comes from that node.
- A new agent receives `buildReactGraph()`: nodes `start`, `think`, `act`, `spawn`, `handoff`, `end` with `primary: "think"` and edges `start→think`, `think→act` on `finishReason = "tool-calls"`, `think→end` on `"stop"` or default, `act→spawn` when spawns exist, `act→handoff` when `handoffAgentId` exists, `act→think`, `spawn→handoff`/`spawn→think`, `handoff→end`. Model-bearing nodes without a model are seeded from the organization's default model; if none exists creation fails. A cyclic graph requires `budget.maxSteps` or `budget.deadlineMs`.
- Editor structure validation (`defineAgent`) checks node ids, ports, expression syntax, and edge references. See [Agents](/agents/) and [Limits reference](/reference/limits/).

Portable agent presets use a separate archive format (`preset.json` with `formatVersion: 1`, `kind: "harnesys.agent-preset"`, `slug`, `version`, optional metadata/source, `agent`, `skills[]`, `mcpServers[]`, plus `skills/<name>/…` files; limits 8 MiB, 64 agents, depth 6, 200 skill files, 512 KiB per skill file) exposed through the presets API. See [Presets](/agents/presets/).

## Board templates

Built-in board templates (`BOARD_TEMPLATES`) create columns with no rules:

| Template key | Name | Description | Columns (`key: category`, entry marked `*`) |
| --- | --- | --- | --- |
| `dev` | Dev | Backlog to review workflow | `backlog: backlog*`, `todo: started`, `in_progress: started`, `in_review: started`, `done: finished`, `cancelled: cancelled` |
| `simple` | Simple | Todo, doing, done | `todo: backlog*`, `doing: started`, `done: finished` |
| `crm` | CRM | Lead pipeline | `lead: backlog*`, `qualified: started`, `negotiation: started`, `won: finished`, `lost: cancelled` |
| `blank` | Blank | Minimal board | `backlog: backlog*`, `in_progress: started`, `done: finished` |

Status keys match `^[a-z0-9][a-z0-9_-]{1,38}$`; every board needs at least two statuses and exactly one entry column. `BoardStatus` fields: `key`, `label`, `category` (`backlog`, `started`, `finished`, `cancelled`), `order`, `color?`, `isEntry`, `maxRunsPerStatus?`, `maxConcurrentRuns?`. Board export/import uses `harnesys.board` documents: version `1` (`format`, `version: 1`, `exportedAt`, `board`) and version `2` (adds `workflows[]` snapshots of published workflow specs). A saved board preset uses `harnesys.board-preset` (`formatVersion: 1`, `kind`, `id`, `version`, `name`, `description?`, `author?`, `tags[]`, `body`). Full import/export guidance is in [Boards](/work/boards/).

## Rule scripts

A board rule action `run_script` embeds a script and optional gate metadata in the rule JSON:

```json
{
  "type": "run_script",
  "step": "lint",
  "script": {
    "command": "./scripts/lint.sh",
    "args": ["--json"],
    "shell": "bash",
    "timeoutS": 60,
    "env": { "LINT_MODE": "strict" }
  },
  "verdicts": ["clean", "needs_fix"],
  "phase": "gate",
  "comment": "always"
}
```

- `step` matches `^[a-z0-9][a-z0-9_-]{0,48}$` and is referenced by matching `script_settled` triggers.
- `script`: `command` (1–8,000 chars), optional `args` (up to 64 strings, each ≤ 4,000 chars; executed as argv without a shell when present), `shell` (`bash` default, `zsh`, `sh`, `powershell`), `timeoutS` (1–3,600, default 30), optional `env` (keys `^[A-Z_][A-Z0-9_]*$`, values ≤ 4,000 chars).
- `verdicts`: 1–20 unique lowercase slugs (`^[a-z0-9][a-z0-9_-]{0,38}---
title: "File formats"
order: 4
description: "Schemas and examples for SKILL.md, MCP configuration, plugin manifests, add-on manifests, agent graph JSON, board templates, and board rule scripts."
---

# File formats

All formats below are defined by Zod schemas in `packages/harnesys`, `packages/contracts`, or `@harnesys/sdk` and validated when read or saved. Feature guides live in [Skills](/skills/authoring/), [MCP servers](/integrations/mcp/), [Plugins](/integrations/plugins/), [Add-ons](/integrations/addons/authoring/), and [Boards](/work/boards/).

## SKILL.md

A skill is a directory containing `SKILL.md` plus optional supporting files. `SKILL.md` starts with YAML frontmatter and has a non-empty Markdown instruction body (`parseSkillFile`).

| Frontmatter key | Required | Type | Notes |
| --- | --- | --- | --- |
| `name` | yes | non-empty string | Kebab-case when created through org skill APIs (`^[a-z0-9][a-z0-9-]*$`) |
| `description` | yes | non-empty string | Shown in skill lists |
| `when_to_use` (or `whenToUse`) | no | string | Trigger guidance used for discovery |
| `disable-model-invocation` (or `disableModelInvocation`) | no | boolean | Defaults false; non-boolean fails parse |

```markdown
---
name: release-notes
description: Draft release notes from merged changes.
when_to_use: When asked to summarize commits or prepare a release.
disable-model-invocation: false
---

# Release notes
List user-visible changes grouped by feature, fix, and chore.
```

Lint rules (`lintSkill`): body max 64,000 characters (warning above 20,000); `when_to_use` max 500 characters (recommended ≤ 280, vague values warn); empty description/body are errors; warnings flag injection-like patterns (ignore previous instructions, system prompt extraction, secret exfiltration, `curl`/`wget` piped to shell, approval bypass, `<script>`). Org skill creation requires `whenToUse`; personal skills (`scope: "personal"`, stored per user under `<HARNESYS_HOME>/orgs/<orgId>/users/<userId>/skills/`) use the same SKILL.md contract and lint rules but have no proposals or version history; add-on skill directories allow up to 32 supporting files, 256 KiB per file and 1 MiB total. Creation endpoints for org and personal skills accept optional supporting `files: [{ path, content }]` written next to `SKILL.md`; updates replace supporting files with the full supplied list. See [Skill authoring](/skills/authoring/).

## mcp.json

### Org MCP configuration

`<HARNESYS_HOME>/orgs/<orgId>/mcp.json` is `{ "mcpServers": { "<serverId>": entry } }`. Each entry has `command` (stdio) or `url` (remote), optional `args`, `env`, `type`, `headers`, `enabled`, and the host-maintained `lastCheck` (`{ at, connected, error? }`). `enabled: false` entries may omit command/url; otherwise an entry requires `command` or `url`. Transport is inferred as `stdio` when `command` is present, `sse` when `type === "sse"`, otherwise `http`. Runtime start and vault-resolution errors are returned as live `error` fields by `/orgs/:orgId/mcp` and `/config`; they are not written into `mcp.json`.

```json
{
  "mcpServers": {
    "filesystem": { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-filesystem", "/srv"] },
    "docs": { "url": "https://mcp.example.com/sse", "type": "sse", "headers": { "Authorization": "Bearer …" } }
  }
}
```

Validation errors surface as `McpValidationException` (`Invalid mcp.json: …` or `stdio transport requires command` / `<transport> transport requires url`). The REST API upserts a server with `{ transport: "stdio" | "http" | "sse", enabled?, command?, args?, env?, url?, headers? }`.

### Plugin MCP files

Plugins can contribute servers in two formats, detected by root manifest:

- **Agent Plugins** (`plugin.json` present): `mcp.json` with optional `$schema` `https://agent-plugins.org/schemas/1.0.0/mcp.schema.json` and `mcpServers.<key>` entries of `type: "stdio"` (`command` bare executable or `./relative`, `args`, `env`, `cwd`), `"streamable-http"`, or `"sse"` (`url`, `headers`). Unknown fields are rejected; `env` cannot contain `PLUGIN_ROOT`/`PLUGIN_DATA`; variables `${PLUGIN_ROOT}`, `${PLUGIN_DATA}`, and `${user_config.*}` are expanded (not allowed in headers).
- **Claude-compatible** (`.claude-plugin/plugin.json` present): `.mcp.json` is either a name → config map or `{ "mcpServers": { … } }`; entries accept `command`, `args`, `env`, `cwd`, `url`, `headers`, `type`/`transport` (`sse`, `streamable-http`, `http`, or stdio when `command` is set).

## Plugin manifest

Two manifests are recognized by `load-plugin`:

**Agent Plugins `plugin.json`:** `$schema` must be `https://agent-plugins.org/schemas/1.0.0/plugin.schema.json` when present. Top-level keys: `$schema`, `name`, `version`, `description`, `author`, `homepage`, `repository`, `license`, `keywords`, `extensions`. Unknown keys are warnings; schema violations are errors. Default component discovery uses `skills/<name>/SKILL.md` (also root `SKILL.md`), `mcp.json`, plus the extensions namespace.

**Claude-compatible `.claude-plugin/plugin.json`:** known keys are `$schema`, `name`, `version`, `description`, `author`, `homepage`, `repository`, `license`, `keywords`, `dependencies`, `hooks`, `commands`, `agents`, `skills`, `outputStyles`, `workflows`, `themes`, `channels`, `mcpServers`, `lspServers`, `monitors`, `settings`, `userConfig`, `defaultEnabled`, `experimental`. Path override keys (`skills`, `commands`, `agents`, `hooks`, `mcpServers`, `lspServers`, `outputStyles`, `workflows`) accept a path string, string array, or object map; components are discovered from their conventional directories when not overridden. Marketplaces use `.claude-plugin/marketplace.json` or root `marketplace.json`.

```json
{
  "name": "example-plugin",
  "version": "1.0.0",
  "description": "Adds project checks",
  "userConfig": { "mode": { "type": "string", "title": "Mode" } },
  "skills": "./skills",
  "mcpServers": "./mcp.json"
}
```

The example above is Claude-compatible `.claude-plugin/plugin.json`; an Agent Plugins `plugin.json` contains only its identity/metadata keys and `extensions`. See [Plugins](/integrations/plugins/) for installation sources, grants, diagnostics, and per-agent enablement.

## Add-on manifest

Every add-on has `addon.json` validated by `AddonManifestSchema` and `validateManifest`.

| Field | Requirement |
| --- | --- |
| `id` | `^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$` (`<publisher>.<name>`) |
| `version` | Semver `^\d+\.\d+\.\d+$` |
| `platform` | Positive integer; host supports major `1`; other majors fail compatibility (`platform_unsupported:<n>`) |
| `title`, `description` | L10n: string or `{ "<locale>": "text" }` map; `%key%` placeholders resolved from l10n files |
| `icon`, `color`, `homepage`, `license` | Optional; icon is a Lucide name or bundled `assets/*.svg`; color `#RRGGBB` |
| `runtime` | `{ "entry": "dist/index.js", "profile": "trusted" \| "restricted" }` |
| `activation` | `"lazy"` or `"resident"`; `resident` requires the `lifecycle.resident` permission |
| `permissions` | Array of `{ id, scope?, reason, optional? }`; ids must be known `KNOWN_PERMISSION_IDS` |
| `connections` | Array of `{ id, label, accountKinds[], scopes?, cardinality: "one" \| "many", optional? }` |
| `data` | Optional `{ "migrations": "<dir>", "quotaMb"?: positive int }` |
| `features` | Optional string array; unknown features fail compatibility (`feature_missing:<name>`) |
| `contributions` | Array of `{ id: kebab-slug, family, v?, optional?, descriptor }` |

```json
{
  "id": "harnesys.notify-webhook",
  "version": "1.1.0",
  "platform": 1,
  "title": "Webhook notifications",
  "description": "Delivers notifications to an outbound HTTP endpoint.",
  "runtime": { "entry": "dist/index.js", "profile": "trusted" },
  "activation": "lazy",
  "connections": [],
  "permissions": [{ "id": "http.fetch", "reason": "deliver notifications to user-configured URLs" }],
  "contributions": [
    { "id": "webhook", "family": "notification", "descriptor": { "kind": "webhook", "title": "Webhook" } }
  ]
}
```

Known contribution families (`packages/sdk/src/families/registry.ts`): `tool-pack`, `trigger`, `event`, `job`, `worker`, `route`, `transport`, `hook`, `notification`, `content`, `config`, `view`, `source-kind`, `mcp`, `lsp`, `viewer`, `dashboard`. Validation reports `unknown_family` (error unless `optional: true`), `duplicate_contribution_id`, `duplicate_id` for entity ids (`id`/`name`/`kind`/`provider` in families with uniqueness), `descriptor_schema` errors, `unknown_connection` references, and `unknown_permission`. Manifest descriptor size is capped at 256 KiB. See [Add-on authoring](/integrations/addons/authoring/).

## Agent graph JSON

`config.graphJson` stores the executable graph:

```json
{
  "nodes": {
    "start": { "type": "core:start" },
    "think": { "type": "llm:generate", "prompt": "main", "messages": "$state.messages", "model": { "provider": "openai", "model": "gpt-5" } },
    "act": { "type": "tool:call", "calls": "$output.toolCalls", "concurrency": "parallel" },
    "end": { "type": "core:end" }
  },
  "edges": [
    { "from": "start", "to": "think" },
    { "from": "think", "to": "act", "when": "$output.finishReason = \"tool-calls\"" },
    { "from": "think", "to": "end" },
    { "from": "act", "to": "think" }
  ],
  "primary": "think"
}
```

- `nodes` is a map of node id → node; node `type` is one of `core:start`, `core:end` (`output?`), `llm:generate` (`model?`, `prompt`, `messages?`, `tools?`, `output?` JSON Schema), `tool:call` (fixed `name` + `args`, or batch `calls` + `concurrency` + optional `barrier`/`approve`), `control:assign` (`patch`), `control:route` (`routes`, optional `prompt`/`model`/`minConfidence`/`onError`), `control:spawn` (`calls`), `control:map` (`items`, `enter`, `body[]`, `concurrency`, `barrier?`, `timeoutMs?`, `onTimeout?`, `instruction?`, `maxTokensPerItem?`), `control:yield` (`value?`), `control:goto` (`target`), `control:interrupt` (`reason`, `resumeSchema`), `control:wait` (`delayMs?`, `untilMs?`, `awaitKey?`, `timeoutMs?`, `onTimeout?`, `reason?`, `resumeSchema?`), `control:handoff` (`agentId`, `input`), or `custom:<name>` (`config?`).
- `edges` are `{ from, to, when? }`; `when` is an expression evaluated against `$input`, `$output`, `$state`, `$slots`, etc. Edges without `when` always match.
- `primary` names the default `llm:generate` node used by chat and model projections; the agent's reported primary model comes from that node.
- A new agent receives `buildReactGraph()`: nodes `start`, `think`, `act`, `spawn`, `handoff`, `end` with `primary: "think"` and edges `start→think`, `think→act` on `finishReason = "tool-calls"`, `think→end` on `"stop"` or default, `act→spawn` when spawns exist, `act→handoff` when `handoffAgentId` exists, `act→think`, `spawn→handoff`/`spawn→think`, `handoff→end`. Model-bearing nodes without a model are seeded from the organization's default model; if none exists creation fails. A cyclic graph requires `budget.maxSteps` or `budget.deadlineMs`.
- Editor structure validation (`defineAgent`) checks node ids, ports, expression syntax, and edge references. See [Agents](/agents/) and [Limits reference](/reference/limits/).

Portable agent presets use a separate archive format (`preset.json` with `formatVersion: 1`, `kind: "harnesys.agent-preset"`, `slug`, `version`, optional metadata/source, `agent`, `skills[]`, `mcpServers[]`, plus `skills/<name>/…` files; limits 8 MiB, 64 agents, depth 6, 200 skill files, 512 KiB per skill file) exposed through the presets API. See [Presets](/agents/presets/).

## Board templates

Built-in board templates (`BOARD_TEMPLATES`) create columns with no rules:

| Template key | Name | Description | Columns (`key: category`, entry marked `*`) |
| --- | --- | --- | --- |
| `dev` | Dev | Backlog to review workflow | `backlog: backlog*`, `todo: started`, `in_progress: started`, `in_review: started`, `done: finished`, `cancelled: cancelled` |
| `simple` | Simple | Todo, doing, done | `todo: backlog*`, `doing: started`, `done: finished` |
| `crm` | CRM | Lead pipeline | `lead: backlog*`, `qualified: started`, `negotiation: started`, `won: finished`, `lost: cancelled` |
| `blank` | Blank | Minimal board | `backlog: backlog*`, `in_progress: started`, `done: finished` |

Status keys match `^[a-z0-9][a-z0-9_-]{1,38}$`; every board needs at least two statuses and exactly one entry column. `BoardStatus` fields: `key`, `label`, `category` (`backlog`, `started`, `finished`, `cancelled`), `order`, `color?`, `isEntry`, `maxRunsPerStatus?`, `maxConcurrentRuns?`. Board export/import uses `harnesys.board` documents: version `1` (`format`, `version: 1`, `exportedAt`, `board`) and version `2` (adds `workflows[]` snapshots of published workflow specs). A saved board preset uses `harnesys.board-preset` (`formatVersion: 1`, `kind`, `id`, `version`, `name`, `description?`, `author?`, `tags[]`, `body`). Full import/export guidance is in [Boards](/work/boards/).

## Rule scripts

A board rule action `run_script` embeds a script and optional gate metadata in the rule JSON:

```json
{
  "type": "run_script",
  "step": "lint",
  "script": {
    "command": "./scripts/lint.sh",
    "args": ["--json"],
    "shell": "bash",
    "timeoutS": 60,
    "env": { "LINT_MODE": "strict" }
  },
  "verdicts": ["clean", "needs_fix"],
  "phase": "gate",
  "comment": "always"
}
```

- `step` matches `^[a-z0-9][a-z0-9_-]{0,48}$` and is referenced by matching `script_settled` triggers.
- `script`: `command` (1–8,000 chars), optional `args` (up to 64 strings, each ≤ 4,000 chars; executed as argv without a shell when present), `shell` (`bash` default, `zsh`, `sh`, `powershell`), `timeoutS` (1–3,600, default 30), optional `env` (keys `^[A-Z_][A-Z0-9_]*$`, values ≤ 4,000 chars).
); with verdicts declared, exit 0 stdout must be one JSON object whose `verdict` is in the list or it settles `failed`.
- `phase`: `gate` (default; runs before dispatch and holds it until settlement) or `effect` (detached side effect).
- `comment`: `always` (default), `on_failure`, or `never`.

The script runs in the card workspace with cwd resolved from the issue source/worktree and receives a JSON document on stdin:

```json
{
  "kind": "board-script",
  "step": "lint",
  "phase": "gate",
  "orgId": "…",
  "boardId": "…",
  "boardName": "Dev",
  "issueId": "…",
  "statusKey": "in_progress",
  "workspace": "/abs/path",
  "firedAt": "2026-12-27T00:00:00.000Z",
  "dryRun": false,
  "issue": { "id": "…", "title": "…", "statusKey": "in_progress", "priority": 2, "type": "task", "labels": [], "sourceId": "…" },
  "board": { "id": "…", "name": "Dev" }
}
```

The process environment includes `PATH`, `HOME`, `LANG`, `TMPDIR` (when set), the script's declared `env`, then harness variables: `HARNESYS_SCRIPT_STEP`, `HARNESYS_SCRIPT_PHASE`, `HARNESYS_ORG_ID`, `HARNESYS_BOARD_ID`, `HARNESYS_ISSUE_ID`, `HARNESYS_STATUS`, `HARNESYS_WORKSPACE`. Exit `0` settles `completed`; non-zero `failed`; timeout `timeout`; cancellation `cancelled`. Trigger scripts for add-on automations (`TriggerScriptSchema`) share the script object shape and env key rules; pre/post automation scripts use timeout defaults 30 s, max 600 s for gate/post scripts and 3,600 s for scripts-only jobs (`agent: conditional | never`), with `gate` variants `exit-code`, `stdout` (`contains`/`regex`), or `json` (`truthy`/`exists`/`equals`). See [Board rules and scripts](/work/rules/) and [Automations](/automation/).
