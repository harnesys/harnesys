import type {
  AgentPresetBody,
  CreateAgentBody,
  TeamBootstrapAgentInput,
} from '@harnesys/contracts';
import { packsForTools } from 'harnesys';
import { TeamValidationException } from '../../domain/teams/team.error.ts';
import { DEFAULT_REACT_BUDGET } from '../agents/react-preset.ts';
import type { TeamBootstrapPlanAgent, TeamBootstrapPlanInput } from './bootstrap-org-team.plan.ts';

export function planAgents(input: TeamBootstrapPlanInput): TeamBootstrapPlanAgent[] {
  const names = new Set(input.existingAgentNames);
  return input.body.agents.map((agent) => planAgent(input, agent, names));
}

interface PlannedIdentity {
  name: string;
  role: string;
  instructions: string;
}

function planAgent(
  input: TeamBootstrapPlanInput,
  agent: TeamBootstrapAgentInput,
  names: Set<string>,
): TeamBootstrapPlanAgent {
  const presetBody = resolvePreset(input, agent);
  const preset = presetBody?.agent;
  const name = agent.name ?? preset?.name;
  const role = agent.role ?? preset?.role;
  const instructions = agent.instructions ?? preset?.instructions;
  if (name === undefined || role === undefined || instructions === undefined) {
    throw new TeamValidationException(
      `agent "${agent.key}" needs a presetId or explicit name, role and instructions`,
    );
  }
  assertName(names, name);
  const ownerActorId = resolveOwner(input, agent);
  assertSources(input.knownSourceIds, agent);
  return {
    key: agent.key,
    name,
    ownerActorId,
    unit: agent.unit ?? null,
    unitRole: agent.unitRole,
    isPrimary: agent.isPrimary,
    body: buildAgentBody(input, agent, presetBody, { name, role, instructions }),
  };
}

function resolvePreset(
  input: TeamBootstrapPlanInput,
  agent: TeamBootstrapAgentInput,
): AgentPresetBody | undefined {
  if (agent.presetId === undefined) {
    return undefined;
  }
  const preset = input.presets.get(agent.key);
  if (preset === undefined) {
    throw new TeamValidationException(`unknown agent preset for "${agent.key}"`);
  }
  return preset;
}

function assertName(names: Set<string>, name: string): void {
  if (names.has(name)) {
    throw new TeamValidationException(`agent name "${name}" already exists or repeats`);
  }
  names.add(name);
}

function resolveOwner(
  input: TeamBootstrapPlanInput,
  agent: TeamBootstrapAgentInput,
): string | null {
  const ownerActorId =
    agent.ownerActorId === null
      ? null
      : (agent.ownerActorId ?? input.body.defaultOwnerActorId ?? null);
  if (ownerActorId !== null && !input.knownOwnerActorIds.has(ownerActorId)) {
    throw new TeamValidationException(
      `agent "${agent.key}" references unavailable owner actor ${ownerActorId}`,
    );
  }
  return ownerActorId;
}

function assertSources(knownSourceIds: ReadonlySet<string>, agent: TeamBootstrapAgentInput): void {
  const sourceIds = [...(agent.sharedSourceIds ?? []), ...Object.keys(agent.sourceLevels ?? {})];
  for (const sourceId of sourceIds) {
    if (!knownSourceIds.has(sourceId)) {
      throw new TeamValidationException(
        `agent "${agent.key}" references unknown source "${sourceId}"`,
      );
    }
  }
}

function buildAgentBody(
  input: TeamBootstrapPlanInput,
  agent: TeamBootstrapAgentInput,
  preset: AgentPresetBody | undefined,
  identity: PlannedIdentity,
): CreateAgentBody {
  const root = preset?.agent;
  const presetConfig = root?.config ?? {};
  const tools =
    agent.tools ?? stringArrayOf(presetConfig.toolsJson ?? presetConfig.tools) ?? undefined;
  return {
    name: identity.name,
    role: identity.role,
    instructions: identity.instructions,
    level: 'top',
    ...(agent.budgetUsdDaily !== undefined ? { budgetUsdDaily: agent.budgetUsdDaily } : {}),
    sharedSourceIds: agent.sharedSourceIds ?? [],
    ...(agent.sourceLevels !== undefined ? { sourceLevels: agent.sourceLevels } : {}),
    skills: agent.skills ?? root?.skills ?? [],
    mcpServers: agent.mcpServers ?? root?.mcpServers ?? [],
    ...(tools !== undefined ? { tools } : {}),
    config: buildConfig(input, agent, preset, tools),
  };
}

function buildConfig(
  input: TeamBootstrapPlanInput,
  agent: TeamBootstrapAgentInput,
  preset: AgentPresetBody | undefined,
  tools: readonly string[] | undefined,
): Record<string, unknown> {
  const root = preset?.agent;
  const presetConfig = root?.config ?? {};
  const config: Record<string, unknown> = {};
  let budgetJson = agent.budget ?? objectOf(presetConfig.budgetJson);
  if (budgetJson === undefined && preset !== undefined) {
    budgetJson = DEFAULT_REACT_BUDGET;
  }
  setConfig(config, 'graphJson', agent.graph ?? objectOf(presetConfig.graphJson));
  setConfig(config, 'budgetJson', budgetJson);
  const packs =
    agent.packs ??
    (objectOf(presetConfig.capabilitiesJson) as
      | Record<string, Record<string, unknown> | null>
      | undefined);
  const capabilitiesJson = resolveCapabilities(input, agent, packs, tools);
  if (capabilitiesJson !== undefined) {
    config.capabilitiesJson = capabilitiesJson;
    config.capabilitiesExplicit = true;
  }
  setConfig(config, 'permissionsJson', agent.permissions ?? objectOf(presetConfig.permissionsJson));
  setConfig(
    config,
    'color',
    agent.color ?? (typeof presetConfig.color === 'string' ? presetConfig.color : undefined),
  );
  return config;
}

function objectOf(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function stringArrayOf(value: unknown): string[] | undefined {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
    ? (value as string[])
    : undefined;
}

function resolveCapabilities(
  input: TeamBootstrapPlanInput,
  agent: TeamBootstrapAgentInput,
  packs: Record<string, Record<string, unknown> | null> | undefined,
  tools: readonly string[] | undefined,
): Record<string, unknown> | undefined {
  const fromTools = tools === undefined ? {} : ownedPacks(input, agent, tools);
  const capabilitiesJson: Record<string, unknown> = { ...(packs ?? {}), ...fromTools };
  if (packs === undefined && Object.keys(capabilitiesJson).length === 0) {
    return undefined;
  }
  return capabilitiesJson;
}

function ownedPacks(
  input: TeamBootstrapPlanInput,
  agent: TeamBootstrapAgentInput,
  tools: readonly string[],
): Record<string, true> {
  const resolved = packsForTools(tools, input.toolPackIndex);
  if ('error' in resolved) {
    throw new TeamValidationException(`agent "${agent.key}": ${resolved.error}`);
  }
  return resolved.packs;
}

function setConfig(config: Record<string, unknown>, key: string, value: unknown): void {
  if (value !== undefined) {
    config[key] = value;
  }
}
