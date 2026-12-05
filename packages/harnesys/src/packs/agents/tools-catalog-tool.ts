import { CORE_SERVICE_TOOLS } from '../../application/tool-availability.ts';
import type {
  AgentsCatalogPort,
  PackInventoryGroup,
  PackToolInfo,
} from '../../ports/agents-catalog.ts';
import { type SideEffect, type ToolDefinition, tool } from '../../ports/tools.ts';
import type { CreateAgentsToolsParams } from './create-agents-tools.ts';
import { runGuard } from './run-guard.ts';

interface ToolsCatalogInput {
  query?: string;
  detail?: boolean;
}

interface ToolsCatalogRow {
  name: string;
  description: string;
  sideEffect?: SideEffect;
  operations?: string[];
}

const CORE_SERVICE_DESCRIPTION =
  'core service tool for agent runs (exempt from the tools allowlist)';
const DEFERRED_DESCRIPTION =
  'deferred tool for this deployment; call load_tools with the exact name before calling it';

function catalogRow(tool: PackToolInfo): ToolsCatalogRow {
  return {
    name: tool.name,
    description: tool.description,
    ...(tool.sideEffect !== undefined ? { sideEffect: tool.sideEffect } : {}),
    ...(tool.operations !== undefined && tool.operations.length > 0
      ? { operations: tool.operations }
      : {}),
  };
}

function rowMatches(row: ToolsCatalogRow, query: string): boolean {
  return row.name.toLowerCase().includes(query) || row.description.toLowerCase().includes(query);
}

function pushDeferredRows(rows: Map<string, ToolsCatalogRow>, group: PackInventoryGroup): void {
  const disabled = new Set((group.disabledTools ?? []).map((entry) => entry.name));
  for (const name of group.deferred ?? []) {
    if (!rows.has(name) && !disabled.has(name)) {
      rows.set(name, { name, description: DEFERRED_DESCRIPTION });
    }
  }
}

function catalogRows(groups: PackInventoryGroup[]): Map<string, ToolsCatalogRow> {
  const rows = new Map<string, ToolsCatalogRow>();
  for (const group of groups) {
    if (group.availability !== 'enabled') {
      continue;
    }
    for (const entry of group.tools) {
      if (!rows.has(entry.name)) {
        rows.set(entry.name, catalogRow(entry));
      }
    }
    pushDeferredRows(rows, group);
  }
  for (const name of CORE_SERVICE_TOOLS) {
    if (!rows.has(name)) {
      rows.set(name, { name, description: CORE_SERVICE_DESCRIPTION });
    }
  }
  return rows;
}

async function listCatalog(
  agents: AgentsCatalogPort,
  rec: ToolsCatalogInput,
): Promise<{ tools: string[] | ToolsCatalogRow[] } | { error: string }> {
  if (agents.packInventory === undefined) {
    return { error: 'the tool catalog is not available in this deployment' };
  }
  const rows = catalogRows(await agents.packInventory());
  const query = rec.query?.trim().toLowerCase();
  const matched =
    query === undefined || query.length === 0
      ? [...rows.values()]
      : [...rows.values()].filter((row) => rowMatches(row, query));
  return { tools: rec.detail === true ? matched : matched.map((row) => row.name) };
}

export function createToolsCatalogTool(deps: CreateAgentsToolsParams): ToolDefinition {
  return tool('tools_catalog', {
    group: 'agents',
    operations: ['agents'],
    sideEffect: 'read',
    description:
      'Exact tool names to pass as tools on agents_create, agents_create_subagent and agents_update. Default: { tools: [names] }; detail: true returns { tools: [{ name, description, sideEffect?, operations? }] }. query keeps names or descriptions containing the substring (case-insensitive). The list is what this deployment wires up, plus the core service tools every agent run gets; an unknown name on create or update fails with the nearest matches. Prefer the 2-5 names a role actually needs; unused tools cost tokens every step.',
    input: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Keep tools whose name or description contains this substring',
        },
        detail: {
          type: 'boolean',
          description:
            'Return full tool objects { name, description, sideEffect?, operations? } instead of names only',
        },
      },
    },
    execute: async (raw) =>
      runGuard(async () => await listCatalog(deps.agents, (raw ?? {}) as ToolsCatalogInput)),
  });
}
