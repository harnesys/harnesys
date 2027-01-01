import { ForbiddenException } from '@harnesys/brix';
import type { ActorRef, AgentPublic } from '@harnesys/contracts';
import {
  AGENT_AVATAR_EMOJI_CONFIG_KEY,
  AGENT_AVATAR_EMOJIS,
  AGENT_AVATAR_MODE_CONFIG_KEY,
  AGENT_AVATAR_MODES,
  AGENT_MAX_STOP_ATTEMPTS_CONFIG_KEY,
  AgentAvatarEmojiSchema,
  AgentAvatarModeSchema,
  AgentMaxStopAttemptsSchema,
  DEFAULT_MODE_ID,
  normalizeAgentAvatarEmoji,
} from '@harnesys/contracts';
import { type ActorRecord, toActorRef } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import {
  AgentNotFoundException,
  AgentValidationException,
} from '../../domain/agent/agent.error.ts';
import {
  type AgentRecord,
  forbiddenAgentConfigKeyOf,
  SELF_ADMINISTRATION_CONFIG_KEY,
  selfAdministrationEnabledOf,
} from '../../domain/agent/agent.ts';
import { parseExposureMap, toolsFromConfig } from '../../domain/agent/agent-pack-config.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
import { validateConfigGuards } from './agent-change-input.ts';
import { primaryModelOfConfig } from './agent-graph.ts';

export function assertAllowedAgentConfig(config: Record<string, unknown>): void {
  const forbiddenKey = forbiddenAgentConfigKeyOf(config);
  if (forbiddenKey !== null) {
    throw new AgentValidationException(`config contains forbidden key: ${forbiddenKey}`);
  }
  validateConfigGuards(config);
  const avatarMode = config[AGENT_AVATAR_MODE_CONFIG_KEY];
  if (
    avatarMode !== undefined &&
    avatarMode !== null &&
    !AgentAvatarModeSchema.safeParse(avatarMode).success
  ) {
    throw new AgentValidationException(
      `config.${AGENT_AVATAR_MODE_CONFIG_KEY} must be one of: ${AGENT_AVATAR_MODES.join(', ')}`,
    );
  }
  const avatarEmoji = config[AGENT_AVATAR_EMOJI_CONFIG_KEY];
  if (
    avatarEmoji !== undefined &&
    avatarEmoji !== null &&
    !AgentAvatarEmojiSchema.safeParse(normalizeAgentAvatarEmoji(avatarEmoji)).success
  ) {
    throw new AgentValidationException(
      `config.${AGENT_AVATAR_EMOJI_CONFIG_KEY} must be one of: ${AGENT_AVATAR_EMOJIS.join(', ')}`,
    );
  }
  const maxStopAttempts = config[AGENT_MAX_STOP_ATTEMPTS_CONFIG_KEY];
  if (
    maxStopAttempts !== undefined &&
    maxStopAttempts !== null &&
    !AgentMaxStopAttemptsSchema.safeParse(maxStopAttempts).success
  ) {
    throw new AgentValidationException(
      `config.${AGENT_MAX_STOP_ATTEMPTS_CONFIG_KEY} must be a non-negative integer`,
    );
  }
}

export function assertAgentWriteAccess(
  principal: Principal | null | undefined,
  orgId: string,
): void {
  if (principal === null || principal === undefined) {
    return;
  }
  if (
    !authorize(principal, 'agent.manage', { orgId }) ||
    !authorize(principal, 'desk.write', { orgId })
  ) {
    throw new ForbiddenException('agent.manage and desk.write capabilities are required');
  }
}

export async function requireActiveUserActor(
  actors: ActorDirectoryPort,
  orgId: string,
  actorId: string,
): Promise<ActorRecord> {
  const actor = await actors.findById(orgId, actorId);
  if (actor === null) {
    throw new AgentValidationException(
      `agent owner actor not found: ${actorId}; pick an active person actorId from org_directory`,
    );
  }
  if (actor.kind !== 'user') {
    throw new AgentValidationException(
      `agent owner must be a person, but actor ${actorId} is an ${actor.kind}; use the agent's owner actorId instead`,
    );
  }
  if (actor.status !== 'active') {
    throw new AgentValidationException(
      `agent owner ${actor.displayName} (${actorId}) is ${actor.status}; pick an active person actorId from org_directory`,
    );
  }
  return actor;
}

export function toAgentPublic(record: AgentRecord, owner: ActorRef | null = null): AgentPublic {
  const tools = toolsFromConfig(record.config);
  const exposure = exposureMapOf(record.config);
  const exposureDefault = exposureDefaultOf(record.config);
  const publicRecord: AgentPublic = {
    id: record.id,
    orgId: record.orgId,
    name: record.name,
    role: record.role,
    instructions: record.instructions,
    primaryModel: primaryModelOfConfig(record.config),
    budgetUsdDaily: record.budgetUsdDaily,
    selfAdministrationEnabled: selfAdministrationEnabledOf(record.config),
    level: record.level,
    parentId: record.parentId,
    departmentId: record.departmentId,
    owner,
    executionProfileId: record.executionProfileId,
    status: record.status,
    sharedSourceIds: record.sharedSourceIds,
    secretNames: record.secretNames,
    skills: record.skills,
    ...(tools !== undefined ? { tools } : {}),
    ...(exposure !== undefined ? { exposure } : {}),
    ...(exposureDefault !== undefined ? { exposureDefault } : {}),
    mcpServers: record.mcpServers,
    enabledPlugins: record.enabledPlugins,
    defaultModeId: record.defaultModeId,
    defaultWorkspaceRef: record.defaultWorkspaceRef ?? null,
    hooks: record.hooks,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
  if (Object.keys(record.config).length > 0) {
    publicRecord.config = record.config;
  }
  if (Object.keys(record.sourceLevels).length > 0) {
    publicRecord.sourceLevels = record.sourceLevels;
  }
  return publicRecord;
}

export async function ownerRefsOf(
  orgId: string,
  records: readonly AgentRecord[],
  actors: ActorDirectoryPort,
): Promise<Map<string, ActorRef>> {
  const ids = new Set(
    records
      .map((record) => record.ownerActorId)
      .filter((id): id is string => id !== null && id !== undefined),
  );
  if (ids.size === 0) {
    return new Map();
  }
  const directory = await actors.listAll(orgId);
  return new Map(
    directory.filter((actor) => ids.has(actor.id)).map((actor) => [actor.id, toActorRef(actor)]),
  );
}

const HOOK_CONFIG_KEYS = ['hooksJson', 'hooks'];

export function stripHookConfig(config: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config)) {
    if (!HOOK_CONFIG_KEYS.includes(key)) {
      out[key] = value;
    }
  }
  return out;
}

export async function requireAgent(
  agents: AgentRegistryPort,
  orgId: string,
  agentId: string,
): Promise<AgentRecord> {
  const found = await agents.findById(orgId, agentId);
  if (!found) {
    throw new AgentNotFoundException(agentId);
  }
  return found;
}

export async function validateDefaultModeId(
  presets: ModePresetRegistryPort,
  orgId: string,
  defaultModeId: string | null,
  localModeIds?: readonly string[],
): Promise<void> {
  if (defaultModeId === null || defaultModeId === DEFAULT_MODE_ID) {
    return;
  }
  if (localModeIds?.includes(defaultModeId) === true) {
    return;
  }
  if (!(await presets.findById(orgId, defaultModeId))) {
    throw new AgentValidationException(`unknown defaultModeId: ${defaultModeId}`);
  }
}

export function localModeIdsOf(config: Record<string, unknown>): Set<string> {
  const result = new Set<string>();
  const raw = config.modesJson;
  if (!Array.isArray(raw)) {
    return result;
  }
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      continue;
    }
    const id = (entry as Record<string, unknown>).id;
    if (typeof id === 'string') {
      result.add(id);
    }
  }
  return result;
}

export async function validateExecutionProfileId(
  profiles: ExecutionProfilePort,
  orgId: string,
  executionProfileId: string | null,
): Promise<string | null> {
  if (executionProfileId === null) {
    return null;
  }
  if (!(await profiles.findById(orgId, executionProfileId))) {
    throw new AgentValidationException(`unknown executionProfileId: ${executionProfileId}`);
  }
  return executionProfileId;
}

export async function uniqueAgentName(
  agents: AgentRegistryPort,
  orgId: string,
  baseName: string,
): Promise<string> {
  const base = baseName.trim();
  if (!(await agents.findByName(orgId, base))) {
    return base;
  }
  let n = 2;
  while (await agents.findByName(orgId, `${base} ${n}`)) {
    n += 1;
  }
  return `${base} ${n}`;
}

export async function assertUniqueAgentName(
  agents: AgentRegistryPort,
  orgId: string,
  name: string,
  excludeId?: string,
): Promise<void> {
  const taken = (await agents.list(orgId)).find(
    (row) => row.id !== excludeId && row.name.toLowerCase() === name.toLowerCase(),
  );
  if (taken !== undefined) {
    throw new Error(`agent name taken in org: ${name} (existing: ${taken.name})`);
  }
}

export function assertNonEmptyName(name: string | undefined): string {
  const trimmed = name?.trim();
  if (!trimmed) {
    throw new AgentValidationException('agent name is required');
  }
  return trimmed;
}

export async function agentIdsOf(agents: AgentRegistryPort, orgId: string): Promise<Set<string>> {
  return new Set((await agents.list(orgId)).map((agent) => agent.id));
}

export type AgentExposure = Record<string, 'direct' | 'deferred'>;
export type AgentExposureDefault = 'direct' | 'deferred';

export function exposureMapOf(config: Record<string, unknown>): AgentExposure | undefined {
  const { exposure } = parseExposureMap(config.exposureJson);
  return Object.keys(exposure).length > 0 ? exposure : undefined;
}

export function exposureDefaultOf(
  config: Record<string, unknown>,
): AgentExposureDefault | undefined {
  const raw = config.exposureDefault;
  return isExposure(raw) ? raw : undefined;
}

export function withSelfAdministrationConfig(
  config: Record<string, unknown>,
  enabled: boolean | undefined,
): Record<string, unknown> {
  if (enabled === undefined) {
    return config;
  }
  return { ...config, [SELF_ADMINISTRATION_CONFIG_KEY]: enabled };
}

export function withExposureConfig(
  config: Record<string, unknown>,
  exposure: AgentExposure | undefined,
  exposureDefault: AgentExposureDefault | undefined,
): Record<string, unknown> {
  const next = { ...config };
  if (exposure !== undefined) {
    const validated: AgentExposure = {};
    for (const [name, value] of Object.entries(exposure)) {
      if (!isExposure(value)) {
        throw new AgentValidationException(`exposure.${name} must be direct|deferred`);
      }
      validated[name] = value;
    }
    next.exposureJson = validated;
  }
  if (exposureDefault !== undefined) {
    if (!isExposure(exposureDefault)) {
      throw new AgentValidationException('exposureDefault must be direct|deferred');
    }
    next.exposureDefault = exposureDefault;
  }
  return next;
}

function isExposure(value: unknown): value is AgentExposureDefault {
  return value === 'direct' || value === 'deferred';
}
