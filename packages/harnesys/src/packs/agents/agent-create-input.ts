import { validateToolPolicyMap } from '../../application/permissions.ts';
import {
  indexPackInventory,
  packsForTools,
  type ToolPackIndex,
} from '../../application/tools-to-packs.ts';
import type { PackAssignment } from '../../domain/pack.ts';
import { validateToolGuardRules } from '../../domain/tool-guard.ts';
import { canonicalToolNames } from '../../domain/tool-name.ts';

export { canonicalToolNames } from '../../domain/tool-name.ts';

import type {
  AgentCatalogCreateInput,
  AgentsCatalogPort,
  PackInventoryGroup,
} from '../../ports/agents-catalog.ts';
import { parseAgentAvatarEmoji, parseAgentAvatarMode } from './agent-avatar.ts';
import { parseAgentColor } from './agent-color.ts';

interface CreateInputRaw {
  name?: string;
  role?: string;
  instructions?: string;
}

export function requiredTools(raw: unknown): { tools: string[] } | { error: string } {
  if (raw === undefined) {
    return {
      error:
        'tools is required: list the exact tool names this agent needs (call tools_catalog first; prefer 2-5)',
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
export interface CreatePacksResolution {
  packs: Record<string, PackAssignment | null>;
  unverifiedTools: string[];
}

export interface ResolveCreatePacksInput {
  tools: string[];
  inventory: PackInventoryGroup[];
  autoCore: boolean;
  forbiddenPack?: string;
}

function forbiddenToolFailure(
  tools: string[],
  index: ToolPackIndex,
  forbiddenPack: string | undefined,
): { error: string } | null {
  if (forbiddenPack === undefined) {
    return null;
  }
  for (const tool of tools) {
    const owners = index.owners.get(tool);
    if (owners?.includes(forbiddenPack)) {
      return {
        error:
          `tool "${tool}" is forbidden for subagents (nesting ban): the entire agents pack/group ` +
          '(agents_*, modes, modes_list, mode_presets, tools_catalog, agent_change_*) is unavailable to delegates; ' +
          'the parent manages the roster and inspects a child via agents_spawn history (threadId) or the settle report',
      };
    }
  }
  return null;
}

export function resolveCreatePacks(
  input: ResolveCreatePacksInput,
): CreatePacksResolution | { error: string } {
  const index = indexPackInventory(input.inventory);
  const forbidden = forbiddenToolFailure(input.tools, index, input.forbiddenPack);
  if (forbidden !== null) {
    return forbidden;
  }
  const resolved = packsForTools(input.tools, index);
  if ('error' in resolved) {
    return resolved;
  }
  const packs: Record<string, PackAssignment | null> = { ...resolved.packs };
  if (input.autoCore) {
    packs.core = true;
  }
  return { packs, unverifiedTools: resolved.unverified };
}

interface PreparedCreateInput {
  input: AgentCatalogCreateInput;
  error?: string;
}
export function prepareCreateInput(
  raw: AgentCatalogCreateInput,
  packs: Record<string, PackAssignment | null>,
  parentId?: string,
): PreparedCreateInput {
  const colorCheck = parseAgentColor(raw.color);
  const avatarModeCheck = parseAgentAvatarMode(raw.avatarMode);
  const avatarEmojiCheck = parseAgentAvatarEmoji(raw.avatarEmoji);
  const next: AgentCatalogCreateInput = {
    ...raw,
    packs,
    ...(parentId !== undefined ? { parentId } : {}),
    ...(colorCheck.color !== undefined ? { color: colorCheck.color } : {}),
    ...(avatarModeCheck.avatarMode !== undefined ? { avatarMode: avatarModeCheck.avatarMode } : {}),
    ...(avatarEmojiCheck.avatarEmoji !== undefined
      ? { avatarEmoji: avatarEmojiCheck.avatarEmoji }
      : {}),
  };
  let permissionsError: string | undefined;
  if (raw.permissions !== undefined) {
    const parsedPermissions = validateToolPolicyMap(raw.permissions);
    if ('error' in parsedPermissions) {
      permissionsError = parsedPermissions.error;
    } else {
      next.permissions = parsedPermissions.map ?? {};
    }
  }
  const guardsError = applyCreateGuards(raw.guards, next);
  const maxStopAttemptsError = maxStopAttemptsErrorOf(raw.maxStopAttempts);
  return {
    input: next,
    error:
      colorCheck.error ??
      avatarModeCheck.error ??
      avatarEmojiCheck.error ??
      permissionsError ??
      guardsError ??
      maxStopAttemptsError,
  };
}

function applyCreateGuards(raw: unknown, next: AgentCatalogCreateInput): string | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const parsed = validateToolGuardRules(raw);
  if ('error' in parsed) {
    return parsed.error;
  }
  next.guards = parsed.rules;
  return undefined;
}

function maxStopAttemptsErrorOf(value: unknown): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
    return undefined;
  }
  return 'maxStopAttempts must be a non-negative integer';
}

export interface PrepareToolCreateInput {
  raw: AgentCatalogCreateInput;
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
        'the tool catalog is not available in this host; tools cannot be verified before create',
    };
  }
  return await agents.packInventory();
}
