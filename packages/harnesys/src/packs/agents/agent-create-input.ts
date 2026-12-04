import { PACK_PREFIX } from '../../application/capability-explain.ts';
import { CORE_SERVICE_TOOLS } from '../../application/tool-availability.ts';
import { nearestToolNames } from '../../application/tool-name-suggest.ts';
import { type PackAssignment, packsShapeError } from '../../domain/pack.ts';
import { canonicalToolNames, resolveToolAlias } from '../../domain/tool-name.ts';

export { canonicalToolNames } from '../../domain/tool-name.ts';

import type {
  AgentCatalogCreateInput,
  AgentsCatalogPort,
  PackInventoryGroup,
} from '../../ports/agents-catalog.ts';
import { parseAgentColor } from './agent-color.ts';

interface CreateInputRaw {
  name?: string;
  role?: string;
  instructions?: string;
  tools?: unknown;
  packs?: Record<string, PackAssignment | null>;
  capabilities?: Record<string, PackAssignment | null>;
}

export function requiredTools(raw: unknown): { tools: string[] } | { error: string } {
  if (raw === undefined) {
    return {
      error:
        'tools is required: list the exact tool names this agent needs (call packs_tools first; prefer 2-5)',
    };
  }
  const parsed = canonicalToolNames(raw);
  return 'error' in parsed ? { error: `tools ${parsed.error}` } : parsed;
}
export function requiredFieldsError(input: CreateInputRaw): { error: string } | null {
  if (!input.name || !input.role || !input.instructions) {
    return { error: 'name, role, and instructions are required' };
  }
  return null;
}
function packsShapeFailure(packs: unknown): { error: string } | null {
  const shapeError = packsShapeError(packs);
  if (shapeError === null) {
    return null;
  }
  return { error: shapeError };
}
export function subagentPacksFailure(
  packMap: Record<string, PackAssignment | null> | undefined,
): { error: string } | null {
  if (packMap === undefined) {
    return null;
  }
  const invalidPacks = packsShapeFailure(packMap);
  if (invalidPacks !== null) {
    return invalidPacks;
  }
  const ag: unknown = packMap.agents;
  if (ag !== undefined && ag !== null && ag !== false) {
    return {
      error:
        'packs.agents is forbidden for subagents (nesting ban); the parent manages the roster and reads the child toolUse via agents_list/agents_status',
    };
  }
  return null;
}
export interface CreatePacksResolution {
  packs: Record<string, PackAssignment | null>;
  unverifiedTools: string[];
}

export interface ResolveCreatePacksInput {
  tools: string[];
  packs?: Record<string, PackAssignment | null>;
  inventory: PackInventoryGroup[];
  autoCore: boolean;
  forbiddenPack?: string;
}

function packEnabled(value: PackAssignment | null | undefined): boolean {
  return value !== undefined && value !== null && value !== false;
}

function disabledToolsOf(value: PackAssignment | null | undefined): string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return [];
  }
  const disabled = 'disabledTools' in value ? value.disabledTools : undefined;
  return (disabled ?? []).map(resolveToolAlias);
}

function ambiguousToolError(tool: string, owners: string[]): { error: string } {
  return {
    error:
      `tool "${tool}" is declared by multiple packs: ${owners.join(', ')}; ` +
      'a tool may map to one pack, so pass packs explicitly with only one of them enabled',
  };
}

function unknownToolError(tool: string, candidates: Iterable<string>): { error: string } {
  const suggest = nearestToolNames(tool, candidates);
  return {
    error:
      `unknown tool "${tool}": it is not provided by any wired pack, host tool, core service, or MCP server` +
      (suggest.length > 0
        ? `; did you mean: ${suggest.join(', ')}?`
        : '; call packs_tools for exact names'),
  };
}

function selectPackForTool(
  tool: string,
  owners: string[],
  packs: Record<string, PackAssignment | null> | undefined,
): { pack: string } | { error: string } {
  if (packs === undefined) {
    if (owners.length > 1) {
      return ambiguousToolError(tool, owners);
    }
    const owner = owners[0];
    if (owner === undefined) {
      return { error: `tool "${tool}" has no owning pack` };
    }
    return { pack: owner };
  }
  const enabled = owners.filter((owner) => packEnabled(packs[owner]));
  if (enabled.length === 0) {
    const owner = owners[0] ?? 'unknown';
    return {
      error:
        `tool "${tool}" belongs to pack "${owner}", which is not enabled in packs; ` +
        'enable that pack or drop the tool',
    };
  }
  if (enabled.length > 1) {
    return ambiguousToolError(tool, enabled);
  }
  const chosen = enabled[0];
  if (chosen === undefined) {
    return { error: `tool "${tool}" has no enabled owning pack` };
  }
  if (disabledToolsOf(packs[chosen]).includes(tool)) {
    return {
      error: `tool "${tool}" is dropped by disabledTools on pack "${chosen}"; disabledTools wins`,
    };
  }
  return { pack: chosen };
}

interface ToolIndex {
  packTools: Map<string, string[]>;
  hostTools: Set<string>;
  allTools: Set<string>;
}

function indexInventory(inventory: PackInventoryGroup[]): ToolIndex {
  const packTools = new Map<string, string[]>();
  const hostTools = new Set<string>();
  const allTools = new Set<string>(CORE_SERVICE_TOOLS);
  for (const group of inventory) {
    const pack = group.source.startsWith(PACK_PREFIX)
      ? group.source.slice(PACK_PREFIX.length)
      : undefined;
    const names = [...group.tools.map((tool) => tool.name), ...(group.deferred ?? [])];
    for (const name of names) {
      allTools.add(name);
      if (pack === undefined) {
        hostTools.add(name);
        continue;
      }
      const bucket = packTools.get(pack) ?? [];
      if (!bucket.includes(name)) {
        bucket.push(name);
      }
      packTools.set(pack, bucket);
    }
  }
  return { packTools, hostTools, allTools };
}

function decideTool(
  tool: string,
  index: ToolIndex,
  input: ResolveCreatePacksInput,
): { pack: string } | { unverified: true } | { error: string } {
  const owners = [...index.packTools.entries()]
    .filter(([, tools]) => tools.includes(tool))
    .map(([name]) => name);
  if (input.forbiddenPack !== undefined && owners.includes(input.forbiddenPack)) {
    return {
      error: `tool "${tool}" belongs to the "${input.forbiddenPack}" pack, which is forbidden for subagents (nesting ban)`,
    };
  }
  if (owners.length > 0) {
    return selectPackForTool(tool, owners, input.packs);
  }
  if (index.hostTools.has(tool) || CORE_SERVICE_TOOLS.includes(tool)) {
    return { unverified: true };
  }
  return unknownToolError(tool, index.allTools);
}

export function resolveCreatePacks(
  input: ResolveCreatePacksInput,
): CreatePacksResolution | { error: string } {
  const index = indexInventory(input.inventory);
  const inferred: Record<string, PackAssignment | null> = {};
  const unverified: string[] = [];
  for (const tool of input.tools) {
    const decision = decideTool(tool, index, input);
    if ('error' in decision) {
      return decision;
    }
    if ('pack' in decision) {
      if (input.packs === undefined) {
        inferred[decision.pack] = true;
      }
      continue;
    }
    unverified.push(tool);
  }
  if (input.packs !== undefined) {
    return { packs: input.packs, unverifiedTools: unverified };
  }
  if (input.autoCore) {
    inferred.core = true;
  }
  return { packs: inferred, unverifiedTools: unverified };
}

interface PreparedCreateInput {
  input: AgentCatalogCreateInput;
  error?: string;
}
export function prepareCreateInput(
  raw: AgentCatalogCreateInput & { capabilities?: Record<string, PackAssignment | null> },
  packs: Record<string, PackAssignment | null> | undefined,
  parentId?: string,
): PreparedCreateInput {
  const check = parseAgentColor(raw.color);
  const next: AgentCatalogCreateInput & { capabilities?: unknown } = {
    ...raw,
    ...(parentId !== undefined ? { parentId } : {}),
    ...(check.color !== undefined ? { color: check.color } : {}),
    ...(packs !== undefined ? { packs } : {}),
  };
  delete next.capabilities;
  return { input: next, error: check.error };
}

export interface PrepareToolCreateInput {
  raw: AgentCatalogCreateInput & { capabilities?: Record<string, PackAssignment | null> };
  inventory: PackInventoryGroup[];
  autoCore: boolean;
  forbiddenPack?: string;
  parentId?: string;
}

export interface PreparedToolCreate {
  input: AgentCatalogCreateInput;
  unverifiedTools: string[];
}

export function prepareToolCreate(
  request: PrepareToolCreateInput,
): PreparedToolCreate | { error: string } {
  const missing = requiredFieldsError(request.raw);
  if (missing !== null) {
    return missing;
  }
  const parsedTools = requiredTools(request.raw.tools);
  if ('error' in parsedTools) {
    return parsedTools;
  }
  const resolved = resolveCreatePacks({
    tools: parsedTools.tools,
    packs: request.raw.packs ?? request.raw.capabilities,
    inventory: request.inventory,
    autoCore: request.autoCore,
    ...(request.forbiddenPack !== undefined ? { forbiddenPack: request.forbiddenPack } : {}),
  });
  if ('error' in resolved) {
    return resolved;
  }
  const prepared = prepareCreateInput(
    { ...request.raw, tools: parsedTools.tools },
    resolved.packs,
    request.parentId,
  );
  if (prepared.error !== undefined) {
    return { error: prepared.error };
  }
  return { input: prepared.input, unverifiedTools: resolved.unverifiedTools };
}

export async function loadPackInventory(
  agents: AgentsCatalogPort,
): Promise<PackInventoryGroup[] | { error: string }> {
  if (agents.packInventory === undefined) {
    return {
      error:
        'pack inventory is not available in this host; tools cannot be verified against packs or host sources',
    };
  }
  return await agents.packInventory();
}
