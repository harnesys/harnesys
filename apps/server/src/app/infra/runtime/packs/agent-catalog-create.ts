import {
  type AgentCatalogCreateInput,
  type AgentModelRef,
  type CapabilityScope,
  canonicalToolNames,
  type PermissionMap,
  packsShapeError,
} from 'harnesys';
import { assertUniqueAgentName } from '../../../application/agents/agent.helpers.ts';
import {
  graphNeedsModelSeed,
  withSeededGraphModels,
} from '../../../application/agents/agent-graph.ts';
import { assertAgentHooks } from '../../../application/agents/agent-hooks.validation.ts';
import { resolveOrgDefaultModelRef } from '../../../application/agents/org-default-model.ts';
import { buildReactGraph, resolveReactBudget } from '../../../application/agents/react-preset.ts';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../../domain/provider/llm-provider.port.ts';
import { OrgSettingsPort } from '../../../domain/skills/org-settings.port.ts';

export interface AgentCatalogCreateDeps {
  orgId: string;
  agents: AgentRegistryPort;
  providers: LlmProviderPort;
  models: LlmModelPort;
  settings: OrgSettingsPort;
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
  const config = await buildCatalogConfig(deps, input);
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
    defaultRunDirectory: null,
    status: 'active',
    sharedSourceIds: [],
    sourceLevels: {},
    secretNames: [],
    skills: input.skills ?? [],
    mcpServers: input.mcpServers ?? [],
    enabledPlugins: {},
    defaultModeId: null,
    config,
    hooks,
    createdAt: now,
    updatedAt: now,
  });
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
    config.permissionsJson = input.permissions as PermissionMap;
  }
  if (input.color !== undefined) {
    config.color = input.color;
  }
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
