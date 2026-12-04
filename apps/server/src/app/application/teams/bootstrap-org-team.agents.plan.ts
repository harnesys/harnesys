import type {
  AgentPresetBody,
  CreateAgentBody,
  TeamBootstrapAgentInput,
} from '@harnesys/contracts';
import { TeamValidationException } from '../../domain/teams/team.error.ts';
import { DEFAULT_REACT_BUDGET } from '../agents/react-preset.ts';
import type { TeamBootstrapPlanAgent, TeamBootstrapPlanInput } from './bootstrap-org-team.plan.ts';

export function planAgents(input: TeamBootstrapPlanInput): TeamBootstrapPlanAgent[] {
  const names = new Set(input.existingAgentNames);
  return input.body.agents.map((agent) => planAgent(input, agent, names));
}

function planAgent(
  input: TeamBootstrapPlanInput,
  agent: TeamBootstrapAgentInput,
  names: Set<string>,
): TeamBootstrapPlanAgent {
  const preset = resolvePreset(input, agent);
  const name = agent.name ?? preset?.name;
  const role = agent.role ?? preset?.role;
  const instructions = agent.instructions ?? preset?.instructions;
  if (name === undefined || role === undefined || instructions === undefined) {
    throw new TeamValidationException(
      `agent "${agent.key}" needs a presetId or explicit name, role and instructions`,
    );
  }
  assertName(names, name);
  assertModel(input.knownModelIds, agent);
  const ownerActorId = resolveOwner(input, agent);
  assertSources(input.knownSourceIds, agent);
  return {
    key: agent.key,
    name,
    ownerActorId,
    unit: agent.unit ?? null,
    unitRole: agent.unitRole,
    isPrimary: agent.isPrimary,
    body: buildAgentBody(agent, preset, name, role, instructions),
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

function assertModel(knownModelIds: ReadonlySet<string>, agent: TeamBootstrapAgentInput): void {
  if (!knownModelIds.has(agent.modelId)) {
    throw new TeamValidationException(
      `agent "${agent.key}" references unknown model "${agent.modelId}"`,
    );
  }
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
  agent: TeamBootstrapAgentInput,
  preset: AgentPresetBody | undefined,
  name: string,
  role: string,
  instructions: string,
): CreateAgentBody {
  const tools = agent.tools ?? preset?.tools;
  return {
    name,
    role,
    instructions,
    modelId: agent.modelId,
    level: 'top',
    ...(agent.budgetUsdDaily !== undefined ? { budgetUsdDaily: agent.budgetUsdDaily } : {}),
    sharedSourceIds: agent.sharedSourceIds ?? [],
    ...(agent.sourceLevels !== undefined ? { sourceLevels: agent.sourceLevels } : {}),
    skills: agent.skills ?? preset?.skills ?? [],
    mcpServers: agent.mcpServers ?? preset?.mcpServers ?? [],
    ...(tools !== undefined ? { tools } : {}),
    config: buildConfig(agent, preset),
  };
}

function buildConfig(
  agent: TeamBootstrapAgentInput,
  preset: AgentPresetBody | undefined,
): Record<string, unknown> {
  const config: Record<string, unknown> = {};
  let budgetJson = agent.budget ?? preset?.budget;
  if (budgetJson === undefined && preset !== undefined) {
    budgetJson = DEFAULT_REACT_BUDGET;
  }
  setConfig(config, 'graphJson', agent.graph ?? preset?.graph);
  setConfig(config, 'budgetJson', budgetJson);
  const packs = agent.packs ?? preset?.capabilities;
  setConfig(config, 'capabilitiesJson', packs);
  if (packs !== undefined) {
    config.capabilitiesExplicit = true;
  }
  setConfig(config, 'permissionsJson', agent.permissions ?? preset?.permissions);
  setConfig(config, 'color', agent.color ?? preset?.color);
  return config;
}

function setConfig(config: Record<string, unknown>, key: string, value: unknown): void {
  if (value !== undefined) {
    config[key] = value;
  }
}
