import { DEFAULT_MODE_ID, MODE_ID_RE } from '@harnesys/contracts';
import type { AgentModeDefinition } from 'harnesys';
import { isToolAllowed, isToolPolicyKey, toolAllowlistOf } from 'harnesys';
import { AgentValidationException } from '../../domain/agent/agent.error.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { agentPackDeclarations, toolsFromConfig } from '../../domain/agent/agent-pack-config.ts';
import type { ToolPackResolverPort } from '../../domain/agent/tool-pack-resolver.port.ts';
import type { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
import { localModeIdsOf } from './agent.helpers.ts';
import { uniqueStrings } from './agent-change-input.ts';

const MODE_GATES = new Set(['allow', 'ask', 'deny']);
const MAX_MODES = 20;

export function validateModeDefinitions(modes: unknown): AgentModeDefinition[] {
  if (!Array.isArray(modes)) {
    throw new AgentValidationException('modes must be an array');
  }
  if (modes.length > MAX_MODES) {
    throw new AgentValidationException(`modes is limited to ${MAX_MODES} entries`);
  }
  const ids = new Set<string>();
  const result: AgentModeDefinition[] = [];
  for (const mode of modes) {
    const validated = validateMode(mode as AgentModeDefinition);
    if (ids.has(validated.id)) {
      throw new AgentValidationException(`duplicate mode id "${validated.id}"`);
    }
    ids.add(validated.id);
    result.push(validated);
  }
  return result;
}

export async function validateModes(
  toolPacks: ToolPackResolverPort,
  target: AgentRecord,
  modes: AgentModeDefinition[],
): Promise<AgentModeDefinition[]> {
  const result = validateModeDefinitions(modes);
  const allTools = new Set<string>();
  for (const mode of result) {
    for (const tool of mode.tools ?? []) {
      allTools.add(tool);
    }
  }
  await assertToolsGranted(toolPacks, target, allTools);
  return result;
}

async function assertToolsGranted(
  toolPacks: ToolPackResolverPort,
  target: AgentRecord,
  allTools: ReadonlySet<string>,
): Promise<void> {
  if (allTools.size === 0) {
    return;
  }
  const tools = [...allTools];
  const declarations = agentPackDeclarations(target.config).packs;
  try {
    await toolPacks.resolve(tools, declarations);
  } catch (error) {
    throw new AgentValidationException(error instanceof Error ? error.message : String(error));
  }
  const blockedByPack = await toolPacks.blockedTools(tools, declarations);
  if (blockedByPack.length > 0) {
    throw new AgentValidationException(
      `mode tools are not granted to the agent: ${blockedByPack.join(', ')}; add them to the agent first`,
    );
  }
  const allowlist = toolsFromConfig(target.config);
  if (allowlist === undefined) {
    return;
  }
  const allowed = toolAllowlistOf(allowlist);
  const blockedByAllowlist = tools.filter((tool) => !isToolAllowed(allowed, tool));
  if (blockedByAllowlist.length > 0) {
    throw new AgentValidationException(
      `mode tools are not in the agent tools list: ${blockedByAllowlist.join(', ')}; add them to the agent first`,
    );
  }
}

export interface ModeChangeDeps {
  orgId: string;
  modes: ModePresetRegistryPort;
}

export function assertDefaultModeSurvives(
  target: AgentRecord,
  nextModes: AgentModeDefinition[] | null,
): void {
  const defaultModeId = target.defaultModeId;
  if (defaultModeId === null) {
    return;
  }
  if (!localModeIdsOf(target.config).has(defaultModeId)) {
    return;
  }
  const nextLocal = new Set((nextModes ?? []).map((mode) => mode.id));
  if (!nextLocal.has(defaultModeId)) {
    throw new AgentValidationException(
      `change removes default mode "${defaultModeId}"; pass modeId: null or another mode`,
    );
  }
}

export async function validateChangeModeId(
  deps: ModeChangeDeps,
  target: AgentRecord,
  modeId: string | null,
  effectiveLocalModeIds?: ReadonlySet<string>,
): Promise<string | null> {
  if (modeId === null || modeId === DEFAULT_MODE_ID) {
    return modeId;
  }
  const localModeIds = effectiveLocalModeIds ?? localModeIdsOf(target.config);
  if (localModeIds.has(modeId)) {
    return modeId;
  }
  const preset = await deps.modes.findById(deps.orgId, modeId);
  if (preset === null) {
    throw new AgentValidationException(`unknown modeId: ${modeId}`);
  }
  return modeId;
}

function validateIdentity(mode: AgentModeDefinition): { id: string; name: string } {
  const id = typeof mode.id === 'string' ? mode.id.trim() : '';
  if (!MODE_ID_RE.test(id) || id === DEFAULT_MODE_ID) {
    throw new AgentValidationException(
      `mode id "${id}" is invalid: lowercase letters, digits, dash or underscore; "default" is reserved`,
    );
  }
  const name = typeof mode.name === 'string' ? mode.name.trim() : '';
  if (name.length === 0 || name.length > 80) {
    throw new AgentValidationException(`mode "${id}" needs a name of 1..80 chars`);
  }
  return { id, name };
}

function validateMode(mode: AgentModeDefinition): AgentModeDefinition {
  const { id, name } = validateIdentity(mode);
  const description = optionalText(mode.description, `modes.${id}.description`, 200);
  const instructions = optionalText(mode.instructions, `modes.${id}.instructions`, 6000);
  const skills =
    mode.skills === undefined ? undefined : uniqueStrings(mode.skills, `modes.${id}.skills`);
  const tools =
    mode.tools === undefined ? undefined : uniqueStrings(mode.tools, `modes.${id}.tools`);
  return {
    id,
    name,
    ...(description !== undefined ? { description } : {}),
    ...(instructions !== undefined ? { instructions } : {}),
    ...(skills !== undefined && skills.length > 0 ? { skills } : {}),
    ...(tools !== undefined ? { tools } : {}),
    ...(mode.packs !== undefined ? { packs: mode.packs } : {}),
    ...(mode.disabledTools !== undefined
      ? { disabledTools: uniqueStrings(mode.disabledTools, `modes.${id}.disabledTools`) }
      : {}),
    ...(mode.exposure !== undefined ? { exposure: validateModeExposure(mode.exposure, id) } : {}),
    ...(mode.exposureDefault !== undefined
      ? { exposureDefault: validateExposureDefault(mode.exposureDefault, id) }
      : {}),
    ...(mode.permissions !== undefined
      ? { permissions: validateModePermissions(mode.permissions, id) }
      : {}),
  };
}

function optionalText(value: string | undefined, label: string, max: number): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const text = value.trim();
  if (text.length > max) {
    throw new AgentValidationException(`${label} is longer than ${max} chars`);
  }
  return text.length > 0 ? text : undefined;
}

function validateModeExposure(
  exposure: Record<string, 'direct' | 'deferred'>,
  id: string,
): Record<string, 'direct' | 'deferred'> {
  const result: Record<string, 'direct' | 'deferred'> = {};
  for (const [tool, value] of Object.entries(exposure)) {
    if (value !== 'direct' && value !== 'deferred') {
      throw new AgentValidationException(`modes.${id}.exposure.${tool} must be direct or deferred`);
    }
    result[tool] = value;
  }
  return result;
}

function validateExposureDefault(value: 'direct' | 'deferred', id: string): 'direct' | 'deferred' {
  if (value !== 'direct' && value !== 'deferred') {
    throw new AgentValidationException(`modes.${id}.exposureDefault must be direct or deferred`);
  }
  return value;
}

function validateModePermissions(
  permissions: Record<string, string>,
  id: string,
): Record<string, 'allow' | 'ask' | 'deny'> {
  if (typeof permissions !== 'object' || permissions === null || Array.isArray(permissions)) {
    throw new AgentValidationException(
      `modes.${id}.permissions must map tool:<toolName> or tool:<toolName>:<action> to allow|ask|deny`,
    );
  }
  const result: Record<string, 'allow' | 'ask' | 'deny'> = {};
  for (const [rawKey, gate] of Object.entries(permissions)) {
    const key = rawKey.trim();
    if (!isToolPolicyKey(key)) {
      throw new AgentValidationException(
        `modes.${id}.permissions.${rawKey} is not a tool policy key; use tool:<toolName> or tool:<toolName>:<action> (legacy operation permissions such as fs.write are not supported)`,
      );
    }
    if (!MODE_GATES.has(gate)) {
      throw new AgentValidationException(
        `modes.${id}.permissions.${key} must be allow, ask or deny`,
      );
    }
    result[key] = gate as 'allow' | 'ask' | 'deny';
  }
  return result;
}
