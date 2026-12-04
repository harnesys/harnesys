import { PACK_PREFIX } from '../../application/capability-set.ts';
import type { PackInventoryGroup } from '../../ports/agents-catalog.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import type { CreateAgentsToolsParams } from './create-agents-tools.ts';
import { runGuard } from './run-guard.ts';
import { scopeFor } from './scope-for.ts';

function sourceView(group: PackInventoryGroup, detailed: boolean): Record<string, unknown> {
  return {
    source: group.source,
    availability: group.availability,
    ...(group.reason !== undefined ? { reason: group.reason } : {}),
    tools: detailed ? group.tools : group.tools.map((entry) => entry.name),
    ...(group.disabledTools !== undefined ? { disabledTools: group.disabledTools } : {}),
    ...(group.deferred !== undefined ? { deferred: group.deferred } : {}),
    ...(group.toolCount !== undefined ? { toolCount: group.toolCount } : {}),
    ...(group.allowed !== undefined ? { allowed: group.allowed } : {}),
  };
}

export function createPacksToolsTool(deps: CreateAgentsToolsParams): ToolDefinition {
  return tool('packs_tools', {
    group: 'agents',
    operations: ['agents'],
    sideEffect: 'read',
    description:
      'What each tool source actually grants. Default is compact: [{source: "pack:<name>" | "host" | "mcp:<server>", availability: "enabled" | "owner-disabled" | "not-granted" | "runtime-unavailable" | "misconfigured", reason?, tools: ["<tool name>", ...], disabledTools?: [{name, reason}], deferred?, toolCount?, allowed?}] — tool names only. ' +
      'Pass a pack filter or detail: true for the full tool objects [{name, description, sideEffect, operations, interactive}]. ' +
      'availability tells you why a source is (not) usable: enabled = granted and provided by the host; owner-disabled = the owner explicitly disabled it (false/null); not-granted = installed but never granted to this agent (enable it, it is not disabled); runtime-unavailable = granted but the host/fleet does not provide it; misconfigured = the stored pack value is invalid and stays disabled until the owner fixes it. ' +
      'allowed is the intersection with the agent tool allowlist; tools are never hidden because of that allowlist. disabledTools and deferred are listed separately. ' +
      'Read it before composing packs or tools for agents_create / agents_create_subagent: enabling a pack grants ALL tools it carries, so trim per task with the object assignment — ' +
      'packs: { files: { disabledTools: ["write_file"] } } removes single tools, ' +
      'packs: { files: { exposure: { edit_file: "deferred" } } } hides tools from the system prompt until load_tools reveals them. ' +
      "With agentId (default: you) the view is that agent's reality: per-pack overrides from its row are applied and trimmed tools are listed in disabledTools; owner-disabled and not-granted packs are listed for reference, showing what enabling them would carry. " +
      'A smaller toolset is cheaper per step and harder to mis-click.',
    input: {
      type: 'object',
      properties: {
        pack: {
          type: 'string',
          description:
            'Optional filter: pack name ("files"), "host", or an exact source ("mcp:<server>"). A filter always returns full tool objects.',
        },
        detail: {
          type: 'boolean',
          description:
            'Return full tool objects (description, sideEffect, operations, interactive) for every source. Default false returns tool names only.',
        },
        agentId: {
          type: 'string',
          description:
            "Optional agent id: apply that agent's real packs assignments (disabledTools/exposure trims, availability, mcpServers). Defaults to the calling agent.",
        },
      },
    },
    execute: async (raw, execCtx) =>
      runGuard(async () => {
        const port = deps.agents;
        if (port.packInventory === undefined) {
          return { error: 'pack inventory is not available in this deployment' };
        }
        const rec = (raw ?? {}) as { pack?: string; agentId?: string; detail?: boolean };
        const scope = scopeFor(deps, execCtx);
        const target =
          rec.agentId !== undefined && rec.agentId !== scope.agentId
            ? { ...scope, agentId: rec.agentId }
            : scope;
        const groups = await port.packInventory(target);
        const filtered =
          rec.pack === undefined
            ? groups
            : groups.filter(
                (g) => g.source === rec.pack || g.source === `${PACK_PREFIX}${rec.pack}`,
              );
        const detailed = rec.pack !== undefined || rec.detail === true;
        return {
          sources: filtered.map((group) => sourceView(group, detailed)),
          totals: {
            sources: filtered.length,
            tools: filtered.reduce((sum, group) => sum + group.tools.length, 0),
          },
          ...(detailed
            ? {}
            : {
                note: 'Compact mode: tool names only. Re-run with pack:"<source>" (single pack, full details) or detail:true (everything) for descriptions and side-effect flags.',
              }),
        };
      }),
  });
}
