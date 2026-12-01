import { type PackConfig, packsShapeError } from '../../domain/pack.ts';
import type { AgentCatalogCreateInput } from '../../ports/agents-catalog.ts';
import { parseAgentColor } from './agent-color.ts';

interface CreateInputRaw {
  name?: string;
  role?: string;
  instructions?: string;
  packs?: Record<string, PackConfig | null>;
  capabilities?: Record<string, PackConfig | null>;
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
  packMap: Record<string, PackConfig | null> | undefined,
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
interface PreparedCreateInput {
  input: AgentCatalogCreateInput;
  error?: string;
}
export function prepareCreateInput(
  raw: AgentCatalogCreateInput & { capabilities?: Record<string, PackConfig | null> },
  packs: Record<string, PackConfig | null> | undefined,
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
