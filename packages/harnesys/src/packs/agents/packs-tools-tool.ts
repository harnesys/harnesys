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
      'What each tool source grants. Default is compact: [{ source: "pack:<name>" | "host" | "mcp:<server>", availability, reason?, tools: [tool names], disabledTools?, deferred?, toolCount?, allowed? }]. ' +
      'availability: enabled = granted and provided by the host; owner-disabled = the owner set it false/null; not-granted = installed but never granted to this agent (enable it, it is not disabled); runtime-unavailable = granted but this host/fleet does not provide it; misconfigured = stored value invalid, off until the owner fixes it. ' +
      'allowed is the intersection with the agent tool allowlist; tools are never hidden by it. ' +
      'Read it before composing tools/packs for agents_create or agents_create_subagent: enabling a pack grants ALL its tools, so trim per task — packs: { files: { disabledTools: ["write_file"] } } drops single tools, packs: { files: { exposure: { edit_file: "deferred" } } } hides a tool from the system prompt until load_tools. ' +
      "agentId (default: you) shows that agent's reality: its per-pack overrides and trims applied, owner-disabled and not-granted packs listed for reference. A smaller toolset is cheaper per step and harder to mis-call.",
    input: {
      type: 'object',
      properties: {
        pack: {
          type: 'string',
          description:
            'Filter: pack name ("files"), "host", or an exact source ("mcp:<server>"). A filter returns full tool objects.',
        },
        detail: {
          type: 'boolean',
          description:
            'Full tool objects [{name, description, sideEffect, operations, interactive}] for every source; default is tool names only.',
        },
        agentId: { type: 'string' },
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
