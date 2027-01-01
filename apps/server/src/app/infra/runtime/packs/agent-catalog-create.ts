import {
  AGENT_MAX_STOP_ATTEMPTS_CONFIG_KEY,
  AgentMaxStopAttemptsSchema,
} from '@harnesys/contracts';
import { DEFAULT_MODE_ID, modeFromPreset } from '@harnesys/studio-shared';
import {
  type AgentCatalogCreateInput,
  type AgentModelRef,
  type CapabilityScope,
  canonicalToolNames,
  isOn,
  type PackAssignment,
  type PermissionMap,
  packsShapeError,
} from 'harnesys';
import { assertUniqueAgentName } from '../../../application/agents/agent.helpers.ts';
import {
  validateGuards,
  validatePermissions,
} from '../../../application/agents/agent-change-input.ts';
import {
  assertValidGraphConfig,
  graphNeedsModelSeed,
  withSeededGraphModels,
} from '../../../application/agents/agent-graph.ts';
import { assertAgentHooks } from '../../../application/agents/agent-hooks.validation.ts';
import { resolveOrgDefaultModelRef } from '../../../application/agents/org-default-model.ts';
import { buildReactGraph, resolveReactBudget } from '../../../application/agents/react-preset.ts';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import { agentPackDeclarations } from '../../../domain/agent/agent-pack-config.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import type { ModePresetRegistryPort } from '../../../domain/mode-presets/mode-preset-registry.port.ts';
import {
  mergeShellAssignment,
  shellSpecBaseOf,
} from '../../../domain/mode-presets/preset-shell-merge.ts';
import { LlmModelPort, LlmProviderPort } from '../../../domain/provider/llm-provider.port.ts';
import { OrgSettingsPort } from '../../../domain/skills/org-settings.port.ts';
import { type AgentModeConfig, modeByIdOf, modesFromConfig } from '../agent-definition.mapper.ts';

export interface AgentCatalogCreateDeps {
  orgId: string;
  agents: AgentRegistryPort;
  providers: LlmProviderPort;
  models: LlmModelPort;
  settings: OrgSettingsPort;
  modes?: ModePresetRegistryPort;
}

export function agentCatalogCreate(
  deps: AgentCatalogCreateDeps,
): (input: AgentCatalogCreateInput, scope: CapabilityScope) => Promise<AgentRecord> {
  return (input, scope) => createAgentFromCatalog(deps, input, scope);
}

async function createAgentFromCatalog(
  deps: AgentCatalogCreateDeps,
  input: AgentCatalogCreateInput,
  scope: CapabilityScope,
): Promise<AgentRecord> {
  const name = input.name.trim();
  if (!name) {
    throw new Error('agent name cannot be empty');
  }
  await assertUniqueAgentName(deps.agents, deps.orgId, name);
  const creator = await deps.agents.findById(deps.orgId, scope.agentId);
  const mode = await resolveCreateMode(deps, creator, input.modeId);
  const config = await buildCatalogConfig(deps, input);
  if (mode !== undefined) {
    applyModePacksToConfig(config, mode, creator, input.parentId !== undefined);
    config.modesJson = [mode];
  }
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const hooks = assertAgentHooks(input.hooks ?? [], {
    agentId: id,
    mcpServers: input.mcpServers ?? [],
    agentIds: (await deps.agents.list(deps.orgId)).map((row) => row.id),
  });
  return deps.agents.insert({
    id,
    orgId: deps.orgId,
    name,
    role: input.role.trim() || 'Operator',
    instructions: input.instructions,
    budgetUsdDaily: null,
    level: input.parentId ? 'delegate' : 'top',
    parentId: input.parentId ?? null,
    departmentId: null,
    ownerActorId: creator?.ownerActorId ?? null,
    executionProfileId: null,
    status: 'active',
    sharedSourceIds: [],
    sourceLevels: {},
    secretNames: [],
    skills: input.skills ?? [],
    mcpServers: input.mcpServers ?? [],
    enabledPlugins: {},
    defaultModeId: mode?.id ?? null,
    config,
    hooks,
    createdAt: now,
    updatedAt: now,
  });
}

async function resolveCreateMode(
  deps: AgentCatalogCreateDeps,
  creator: AgentRecord | undefined,
  modeId: string | undefined,
): Promise<AgentModeConfig | undefined> {
  if (modeId === undefined || modeId === DEFAULT_MODE_ID) {
    return undefined;
  }
  const local =
    creator === undefined ? undefined : modeByIdOf(modesFromConfig(creator.config), modeId);
  if (local !== undefined) {
    return local;
  }
  const preset =
    deps.modes === undefined ? undefined : await deps.modes.findById(deps.orgId, modeId);
  if (preset !== undefined) {
    return modeFromPreset(preset);
  }
  const presetHint =
    deps.modes === undefined
      ? '; mode presets are unavailable in this host'
      : '; no org mode preset matches';
  throw new Error(
    `unknown mode "${modeId}" for new agent: no agent-local mode on the creator${presetHint}. Create the mode first or pass an existing mode id`,
  );
}

function applyModePacksToConfig(
  config: Record<string, unknown>,
  mode: AgentModeConfig,
  creator: AgentRecord | undefined,
  delegate: boolean,
): void {
  const active = Object.entries(mode.packs ?? {}).filter(([, assignment]) => isOn(assignment));
  if (active.length === 0) {
    return;
  }
  const packs: Record<string, PackAssignment> = { ...agentPackDeclarations(config).packs };
  const creatorPacks =
    delegate && creator !== undefined ? agentPackDeclarations(creator.config).packs : undefined;
  for (const [name, assignment] of active) {
    if (creatorPacks !== undefined && !isOn(creatorPacks[name])) {
      throw new Error(
        `mode "${mode.id}" needs pack "${name}" which the calling agent does not grant; add a tool from that pack to the caller or pick another mode`,
      );
    }
    if (name === 'shell') {
      packs.shell = mergeShellAssignment(
        packs.shell,
        shellSpecBaseOf(assignment),
      ) as PackAssignment;
      continue;
    }
    if (!isOn(packs[name])) {
      packs[name] = assignment as PackAssignment;
    }
  }
  assertPacksShape(packs);
  config.capabilitiesJson = packs;
  config.capabilitiesExplicit = true;
}

async function buildCatalogConfig(
  deps: AgentCatalogCreateDeps,
  input: AgentCatalogCreateInput,
): Promise<Record<string, unknown>> {
  let config: Record<string, unknown> = {
    graphJson: input.graph ?? buildReactGraph(),
    budgetJson: resolveReactBudget(input.parentId !== undefined, input.budget),
  };
  if (input.tools !== undefined) {
    const parsed = canonicalToolNames(input.tools);
    if ('error' in parsed) {
      throw new Error(`tools ${parsed.error}`);
    }
    config.toolsJson = parsed.tools;
  }
  if (input.packs !== undefined) {
    assertPacksShape(input.packs);
    config.capabilitiesJson = input.packs;
    config.capabilitiesExplicit = true;
  }
  if (input.permissions !== undefined) {
    config.permissionsJson = validatePermissions(input.permissions as PermissionMap);
  }
  assignCatalogMetadata(config, input);
  assertValidGraphConfig(config);
  if (graphNeedsModelSeed(config)) {
    const ref =
      input.model === undefined
        ? await resolveOrgDefaultModelRef({
            orgId: deps.orgId,
            settings: deps.settings,
            models: deps.models,
            providers: deps.providers,
          })
        : await resolveInputModelRef(deps, input.model);
    config = withSeededGraphModels(config, ref);
  }
  return config;
}

function assignCatalogMetadata(
  config: Record<string, unknown>,
  input: AgentCatalogCreateInput,
): void {
  if (input.maxStopAttempts !== undefined) {
    if (!AgentMaxStopAttemptsSchema.safeParse(input.maxStopAttempts).success) {
      throw new Error('maxStopAttempts must be a non-negative integer');
    }
    config[AGENT_MAX_STOP_ATTEMPTS_CONFIG_KEY] = input.maxStopAttempts;
  }
  if (input.guards !== undefined) {
    config.guardsJson = validateGuards(input.guards);
  }
  if (input.color !== undefined) {
    config.color = input.color;
  }
  if (input.avatarMode !== undefined) {
    config.avatarMode = input.avatarMode;
  }
  if (input.avatarEmoji !== undefined) {
    config.avatarEmoji = input.avatarEmoji;
  }
}

function assertPacksShape(packs: unknown): void {
  const error = packsShapeError(packs);
  if (error !== null) {
    throw new Error(`invalid packs: ${error}`);
  }
}

async function resolveInputModelRef(
  deps: AgentCatalogCreateDeps,
  ref: AgentModelRef,
): Promise<AgentModelRef> {
  const provider = await deps.providers.findByName(deps.orgId, ref.provider);
  if (!provider) {
    throw new Error(`model provider not found: ${ref.provider}`);
  }
  const model = await deps.models.findByProviderAndName(deps.orgId, provider.id, ref.model);
  if (!model) {
    throw new Error(`model not found: ${ref.provider}/${ref.model}`);
  }
  return ref;
}
