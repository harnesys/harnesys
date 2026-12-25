# Tool Contract Guidelines

Rules every agent-facing surface must satisfy, distilled from the AX audits (board `AX Feedback`) and the
fixes in `docs/AX_AUDIT_2_FIX_PLAN.md`. Applies to tool implementations in `packages/harnesys/src/packs/`,
their descriptions and pack meta, skill prose under `apps/server/assets/skills/`, and the server
use-cases/ports they call. Violations are defects, not style. For research-backed guidance on writing
tool descriptions, parameter schemas and skills (including trigger/output evals), see
[SKILL_AND_TOOL_AUTHORING.md](./SKILL_AND_TOOL_AUTHORING.md).

## Error messages

`runGuard` and its pack-level equivalents transport only the error message string to the agent
(e.g. `packages/harnesys/src/packs/issues/run-guard.ts`, `packages/harnesys/src/ports/...` result funnels).
Guidance placed only in `details` is invisible to agents. Therefore every error an agent can trigger
must embed, in the message text, in this order:

1. what is wrong, naming the exact invalid value;
2. the valid set or the object's identity (name next to id, never a bare UUID);
3. the next step, naming the tool or page that fixes it.

Exemplars to copy, do not rewrite:

- unknown label: `unknown label: X (no label with this id or title; create it first with label action "create")`
  (`apps/server/src/app/application/issues/resolve-issue-labels.ts`)
- unknown status: `unknown statusKey: X (board statuses: ...; see issue_board_list)`
  (`apps/server/src/app/domain/issue/board.error.ts`, `UnknownBoardStatusException`)
- board missing: `apps/server/src/app/domain/issue/issue.error.ts`
- knowledge NOT_INDEXED: owner setup steps (`packages/harnesys/src/packs/memory/create-knowledge-tools.ts`)
- spawn target unknown/ambiguous: replies with the roster (`packages/harnesys/src/packs/agents/`)
- MCP vault key: `vault key "KEY" not found for server <id> — set it in the vault or fix the reference`
  (`apps/server/src/app/application/mcp/resolve-mcp-vault-placeholders.ts`)

Misconfiguration never masquerades as emptiness: an empty result is reserved for genuinely-empty state;
an unconfigured state returns the named gap plus setup steps. Silent fallbacks (empty-string secrets,
skipped servers with no signal, priced-at-zero from missing prices) are forbidden; fix the wiring or
surface the cause.

## Capability states

When a tool, skill or pack cannot be offered, the surface must name the cause instead of a generic
"not found". The five causes are one concept owned by `packages/harnesys/src/application/tool-availability.ts`:

- `owner-disabled`: explicit `false`/`null`, a `disabledTools` trim, or a mode/allowlist trim. This is
  an intentional owner decision; the action is to ask the owner to enable it.
- `not-granted`: the agent was never granted the pack or tool. The action is to ask the owner to grant
  it; it is not disabled.
- `runtime-unavailable`: granted, but the host/fleet does not provide the pack, or the sandbox removed
  an interactive/agents-pack tool. The action is to move the agent or remove the pack; a sandbox-hidden
  tool is the parent's to run.
- `permission-denied`: the tool policy denies the call for this run. Do not retry or work
  around it; the owner or user changes the policy.
- `deferred`: reachable after `load_tools` with the exact name or a `group:<name>` alias.

`tools_catalog` defaults to `{ tools: [names] }` (`detail:true` returns `{ name, description, sideEffect?, operations?, exposure?, source?, state?, group? }`
rows; `scope:"agent"` projects one agent's configured grants with `gate` and `verification`);
`load_tools` accepts `group:<name>` aliases, returns withheld names under `unavailable`
as a flat name list, and its listing defaults to compact deferred rows (`state`, `source`, boundary
rows carry `reason`), filterable and paginated under the output budget (`count`/`total`/`offset`/
`nextOffset`). The two listing tools share the same envelope keys, the same `invalid <field>
"<value>"; valid: <set>` / `limit must be an integer 1..500` / `offset … beyond this listing` error
strings, and the same row-budget rule (whole rows only, the transport clipper never fires on them).
A withheld run row names the layer that withheld it (mode, agent tools allowlist, agent disallowedTools
list, pack disabledTools override, a pack tool collision, host/fleet, permission); the generic
agent-layer text appears only when no explain entry exists or the entry's cause family has no
dedicated text yet.
Agents must
not report these states as bugs, retry the identical call, or substitute another tool; the owner-side causes
are surfaced in the server log and the owner read model instead. A later upgrade that adds a tool does not widen an agent with a `tools` allowlist; the new tool
stays unavailable until it is listed. The same distinction applies to `load_skill`.

## Tool policies and per-action overrides

Policies live in the stored `permissions` map (`config.permissionsJson`, mode
`permissions`, and spawn-call `permissions`). Keys are only `tool:<toolName>` (tool policy)
and `tool:<toolName>:<action>` (action override for tools with a flat `properties.action`
schema). Legacy operation keys (`fs.read`, `fs.write`, `process`, `network`, `mcp`,
`agents`, `mcp_manage`) are removed as user policies: validation rejects them, shipped
presets and builtin mode presets contain only tool keys, and operation metadata stays
technical (sandbox, file/shell rules and catalog-derived defaults). `validatePermissions` /
`validateToolPolicyMap` enforce the namespace and allow|ask|deny gates;
`intersectPermissions`, change-set validation and grant resolution preserve both key shapes.

Defaults derive from tool metadata (`defaultGateForTool`, catalog `defaultGate` on tools and
actions): read/pure tools default to `allow`; side-effectful mutating tools default to `ask`.
An explicit tool policy applies to every action of that tool; an explicit action override
beats it in both directions (`allow` can override tool `deny`, and `deny` can override tool
`allow`). Without an action key the tool policy applies; without either the derived default
applies. `effectiveToolPolicyGate(def, input, permissions)` is the single runtime resolver;
`packCatalog` exposes `defaultGate` on tools and static actions for the UI, and
`AgentCapabilityRegistryEntry` carries optional `defaultGate`. Static action surfaces declare
`properties.action.enum`; dynamic action surfaces declare `properties.action: { type: 'string' }`
without an enum when action names come from their source (for example `automation_action`,
whose ids are add-on kind actions: `status`, `test`, `deliveries`, `rotate_secret`, ...).
`toolActionSchemaIsDynamic` detects that shape (`toolActionNames` stays empty).

Runtime precedence for a validated call:

- explicit `deny` blocks with `permission denied: <policy key>` (the action key for an
  action override, the tool key otherwise) and emits `PermissionDenied`;
- explicit `ask` goes through the approval gate with the policy key as the approval
  `operation`;
- explicit `allow` skips the permission ask for that call (including a derived action `ask`),
  but hard gates still win: sandbox, file/shell rules, callGate deny, static deny hiding,
  and mode disables;
- hooks are gated by representative tool policies: `command` → `tool:shell`, `http` →
  `tool:fetch`, `mcp_tool` → `tool:mcp`, `agent` → `tool:agents_spawn`, `prompt` → none; an
  `ask`/`deny` policy drops the hook.

The Tools section of the agent UI exposes a policy per tool plus per-action Allow / Ask /
Deny selectors for flat action tools; dynamic action tools list the explicit
`tool:<toolName>:<action>` keys already present and let the owner add an action name (stored
with the selected gate, default `ask`). The Tools UI derives defaults from catalog metadata
and the current permission map; runtime resolves from the validated args against `def.input`,
so new or host/MCP action tools get action overrides without extra wiring.

## Compact-by-default listings

Collection tools (rosters, inventories, catalogs) default to the minimally sufficient projection:
the fields needed to decide (identity, enablement, assignments, limits), never full prose bodies the
caller already carries in its system prompt. Full detail is opt-in and self-advertised:

- the tool description states both shapes;
- the compact result itself carries a `note` naming the exact flags: `showing N of T; continue with offset=… or narrow with query/exposure/state/source/group`
  (`tools_catalog`, `load_tools`), `… or narrow with boardId/statusKey/…` (`issue_list`), `scope`/single-agent filter or `verbose:true` (`agents_list`);
- list rows never embed opaque blobs (avatars, inline assets): the tool-view mapper keeps identity fields and drops payloads UI can fetch itself;

Hard budget: a default listing must stay under `DEFAULT_TOOL_OUTPUT_MAX_CHARS`
(`packages/harnesys/src/constants.ts`) so the harness never clips the middle of an inventory.
When trimming, keep decision fields: dropping `instructions` from `agents_list` rows keeps
name/role/model/tools/budget, which is what delegation decisions read.

## Contract surfaces move together

A behavior change ships, in the same diff, every surface that describes it: tool description, pack meta
(`packages/harnesys/src/packs/*/index.ts`), `harnesys-system/references/tools.md`, affected skill prose.
The `tools` allowlist belongs in the same surfaces as `packs`: it narrows pack, host and MCP tools,
cannot be widened by a pack upgrade, and is required by `agents_create` (both `action` values).
Generated skill references (`scripts/gen-widget-skill-refs.ts`, CI `skills:check`) regenerate with the
code, not after it. Preset instructions (`apps/server/assets/presets/agents/<slug>/preset.json`, `agent.instructions`) describe user-configurable
environment conditionally ("the board's review column if it has one; check issue_board_list") because
boards, rosters and statuses are org data, never guaranteed.

## One owner per concept

Field-name sets, enums and validation live in one module consumed everywhere: budget schema fields and
tuning text in `packages/harnesys/src/packs/agents/budget-json-schema.ts`, rule conditions in
`packages/contracts/src/boards.ts` (`RULE_CONDITION_TYPES`), plan status derivation in
`apps/server/src/app/infra/runtime/packs/org-plan.port.ts` (`derivePlanStatus`). Retyped lists are
defects. A field plumbed but consumed by nobody is a contract lie: delete it or wire it.