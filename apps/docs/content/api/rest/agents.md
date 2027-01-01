---
title: "Agents API"
order: 5
description: "Endpoints for agent CRUD, graph-bearing config, capabilities, deletion impact, hooks, and presets."
---

# Agents API

Agents are org-scoped resources controlled by `AgentsController` and `AgentHooksController` under `/api/orgs/:orgId/agents`. `AgentsController` is guarded by `OrgAccessGuard` and `DeskReadGuard`; `POST`, `PATCH`, and `DELETE` also attach `DeskWriteGuard`. Mutation use cases additionally require both `agent.manage` and `desk.write` (`assertAgentWriteAccess`), so an operator or admin session is required for writes; viewers can list and read.

## CRUD

| Method | Path | Body / query | Response |
| --- | --- | --- | --- |
| `GET` | `/orgs/:orgId/agents` | None | `{ items: AgentPublic[] }`. |
| `GET` | `/orgs/:orgId/agents/:agentId` | None | `AgentPublic`. |
| `POST` | `/orgs/:orgId/agents` | `CreateAgentBody` | `201` `AgentPublic`. |
| `POST` | `/orgs/:orgId/agents/from-preset` | `CreateAgentFromPresetBody` | `201` `AgentPublic`. |
| `PATCH` | `/orgs/:orgId/agents/:agentId` | `UpdateAgentBody` (partial `CreateAgentBody`, with `tools` nullable and `role`/`instructions` optional) | `200` `AgentPublic`. |
| `GET` | `/orgs/:orgId/agents/:agentId/deletion-impact` | None (requires `agent.manage` + `desk.write`) | `AgentDeletionImpactView`. |
| `DELETE` | `/orgs/:orgId/agents/:agentId` | None | `204`; cancels active runs before deleting. |

`AgentPublic` includes `id`, `orgId`, `name`, `role`, `instructions`, derived `primaryModel`, `budgetUsdDaily`, `selfAdministrationEnabled`, `level` (`top` or `delegate`), `parentId`, `departmentId`, `owner`, `executionProfileId`, `status`, `sharedSourceIds`, `sourceLevels?`, `secretNames`, `skills`, `tools?`, `exposure?`, `exposureDefault?`, `mcpServers`, `enabledPlugins`, `defaultModeId`, `defaultWorkspaceRef`, `config?`, `hooks`, `createdAt`, and `updatedAt`.

`CreateAgentBody` requires `name` (trimmed, non-empty). Only `role` (default `Operator`) and `instructions` (default `""`) have schema defaults; every other field is optional. Example body:

```json
{
  "name": "Planner",
  "role": "Operator",
  "instructions": "",
  "ownerActorId": null,
  "level": "top",
  "parentId": null,
  "departmentId": null,
  "executionProfileId": "local",
  "sharedSourceIds": [],
  "secretNames": [],
  "skills": [],
  "tools": [],
  "mcpServers": [],
  "enabledPlugins": {},
  "defaultModeId": null,
  "defaultWorkspaceRef": null,
  "config": {},
  "hooks": []
}
```

- `ownerActorId` is optional; when omitted the creating user's actor becomes owner. Supplying a non-null id validates that it is an active **user** actor (`400`/validation error otherwise).
- Agent names must be unique in the org; duplicates return `409 CONFLICT` (`agent name taken in org`).
- `tools` are canonicalized; `exposure`/`exposureDefault` use `direct` or `deferred`; config keys `tools`/`toolsJson` are managed by the server from the `tools` field.
- Creation seeds a default ReAct graph when no `config.graphJson` is present and fills model refs from the org's default model when needed; the graph lives in `config.graphJson`.
- `deletion-impact` returns `{ actorId, units, openAssignments, ownThreads, groupThreads, activeRuns, subagents, escalationSteps }` for the agent's actor. The `GET` is still behind the controller's read guard, but the use case calls the agent write check.

See [Create agents](/agents/create/) for the UI workflow and fields.

## Graph

There is no separate graph controller route. An agent's graph is stored in `config.graphJson` (with legacy records backfilled) and is updated through `PATCH /orgs/:orgId/agents/:agentId`'s `config` object or a preset body. The server validates graph config and derives `AgentPublic.primaryModel` from the graph's primary model node; the client does not persist `primaryModel`. Graph model refs follow `AgentModelRefSchema` (`provider`, `model`, optional `effort`, optional `generation` settings). See [Agent graph](/agents/graph/), [Graph nodes](/agents/graph/nodes/), and [Expressions](/agents/graph/expressions/) for graph structure and semantics.

## Capabilities

| Method | Path | Response |
| --- | --- | --- |
| `GET` | `/orgs/:orgId/agents/:agentId/capabilities` | `AgentCapabilitiesView`: `explain[]`, `registry[]`, `subagents[]`, optional `issues[]`, and optional `tools: { requested, granted, missing }`. |
| `GET` | `/orgs/:orgId/agents/:agentId/hook-runs?limit=` | `{ items: HookRun[] }`; `limit` is optional, positive, max 100. Hook runs include hook id, event, handler type, status, duration, summary/error, effects, optional run/thread ids, and timestamp. |
| `POST` | `/orgs/:orgId/agents/:agentId/hooks/test` | Body `{ hook: AgentHook }`; validates and runs one hook handler without saving it. Returns `{ status, durationMs, output?, effects[], diagnostics[] }`. |

`AgentHooksController` uses `OrgAccessGuard` and `DeskReadGuard`; `POST /hooks/test` also requires `DeskWriteGuard` and `AgentManageGuard` so a dry-run hook executes only for a writer with `agent.manage`. `AgentCapabilitiesView` is computed from the agent's pack declarations, requested tools, plugins, MCP servers, hooks, and subagent children; `explain` entries identify item, kind, source, status, and reason for tool and hook availability. `AgentCapabilitiesView` is not the same as the org-level `GET /orgs/:orgId/capabilities` and `GET /orgs/:orgId/tools` catalog routes. See [Capabilities](/agents/capabilities/), [Hooks](/agents/hooks/), and [Modes](/agents/modes/).

## Validation

Agent request validation combines `@harnesys/contracts` Zod schemas with use-case checks:

- **Config**: `AgentConfigSchema` is an open record with `superRefine`. It rejects forbidden eval-lab config keys; validates `avatarMode` (`image`, `emoji`, `initials`) and `avatarEmoji` (known mascot ids with legacy aliases normalized); validates `observability`/`observabilityJson` objects (`graphTrace` boolean, `rawRequests` one of `meta`, `full`, `off`); validates `compaction`/`compactionJson` with `CompactionConfigSchema` (for example `protectTokens` below `maxContextTokens` with at least 1,024 tokens free); requires `maxConcurrentRuns` to be a positive integer when present; and requires `maxStopAttempts` to be a non-negative integer when present. The server repeats allowed-key and avatar checks with `AgentValidationException`.
- **Hooks**: `AgentHooksSchema` accepts up to 50 hooks. Events are the fixed `HOOK_EVENT_NAMES` list (`SessionStart`, `SessionEnd`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `PostToolBatch`, `Stop`, `SubagentStart`, `SubagentStop`, `PreCompact`, `PostCompact`, `Notification`, `PermissionRequest`, `PermissionDenied`, `PreModelCall`, `PostModelCall`, `NodeStart`, `NodeEnd`). Handlers are discriminated by `type`: `command` (`command`, optional `args`, `shell` bash/powershell, `timeoutS`, `async`, `env`), `http` (`url`, `headers`, `timeoutS`), `mcp_tool` (`server`, `tool`, `input`, `timeoutS`), `prompt` (`prompt`, optional `model`, `timeoutS`), or `agent` (`prompt`, optional `agentId`, `model`, `timeoutS`). Use-case validation checks referenced MCP servers and agent ids and reports issues on failure.
- **References**: `departmentId` must exist in the org; `defaultModeId` must exist or be a local mode id declared in config; `executionProfileId` must be a valid profile or `local`; `defaultWorkspaceRef` is validated against workspace rules; `parentId` wiring is handled by the agent use cases.
- **Execution profile and department membership**: when `departmentId` is set on create, the agent actor is added as a primary department member; on update, setting a department updates primary membership.
- **Deletion**: active runs are cancelled as part of delete; use `deletion-impact` to inspect assignments, threads, subagents, and escalation steps first.

## Presets

**Agent preset export/create from preset**

| Method | Path | Details |
| --- | --- | --- |
| `GET` | `/orgs/:orgId/agents/:agentId/preset` | Exports the agent as `AgentPresetBody`: `{ agent: AgentBundleAgent, skills: AgentBundleSkill[], mcpServers: AgentBundleMcpServer[] }`. |
| `POST` | `/orgs/:orgId/agents/from-preset` | Body `CreateAgentFromPresetBody`: `{ presetId, name?, parentId? }`. `presetId` matches the preset id pattern; `name` overrides the preset agent name; `parentId` attaches the new agent under an existing agent. Returns `201 AgentPublic`. |

A preset bundle contains the agent fields (`name`, `role`, `instructions`, `budgetUsdDaily?`, `config`, `hooks`, `skills`, `mcpServers`, `enabledPlugins`, `defaultModeId?`, `defaultWorkspaceRef?`, `sources`, `secretNames`, `executionProfile?`, `departmentName?`, `sourceAgentId?`, `subagents[]`), bundled skill files (each must include `SKILL.md`, max 200 files per skill, 512 KiB per file), and MCP server specs. Archive limits are 8 MiB total, 64 agents, depth 6.

**Preset store routes**

`PresetsController` serves the preset catalog and user presets at `/api/presets` (valid user session required; not org-path scoped):

| Method | Path | Details |
| --- | --- | --- |
| `GET` | `/presets?kind=&origin=&expand=body` | Lists presets; `kind` is `agent` or `board`, `origin` is `system`, `user`, or `registry`, `expand=body` includes detail bodies. Response is a list or `{ items, ... }` depending on detail expansion. |
| `GET` | `/presets/:kind/:owner/:name` | Returns `PresetDetail` (`agent` or `board` variant) including `body`. |
| `POST` | `/presets` | Saves an agent or board preset (`SavePresetBody`, discriminated by `kind`); returns `201 PresetDetail`. |
| `PATCH` | `/presets/:kind/:owner/:name` | Replaces the saved preset at the path; returns `PresetDetail`. |
| `DELETE` | `/presets/:kind/:owner/:name` | Removes a user preset; `204`. |
| `GET` | `/presets/:kind/:owner/:name/export` | Downloads the preset archive with content type and attachment filename from the export use case. |
| `POST` | `/presets/import` | Accepts a preset archive as multipart `file` or raw body; empty input returns validation error; returns import result with the imported preset metadata. |

Preset errors use `PRESET_NOT_FOUND` 404, `PRESET_VALIDATION` 400, `PRESET_CONFLICT` 409, and `PRESET_IMMUTABLE` 403 (system presets cannot be changed). The board preset body is `BoardTransferBoard`; rule actions in presets also allow `assign_role`, `assign_agent`, and `notify_owner` in addition to standard board actions.

**Mode presets**

`ModePresetsController` at `/orgs/:orgId/mode-presets` lists, creates, patches, and deletes org mode presets (`GET`, `POST` 201, `PATCH :id`, `DELETE :id` 204). Bodies are `CreateModePresetBody` and `UpdateModePresetBody`; mode ids use the mode id pattern, and `default` is reserved. See [Presets](/agents/presets/) and [Modes](/agents/modes/).
