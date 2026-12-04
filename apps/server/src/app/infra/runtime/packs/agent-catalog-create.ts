import {
  type AgentCatalogCreateInput,
  type CapabilityScope,
  canonicalToolNames,
  type PermissionMap,
  packsShapeError,
} from 'harnesys';
import { assertAgentHooks } from '../../../application/agents/agent-hooks.validation.ts';
import { buildReactGraph, resolveReactBudget } from '../../../application/agents/react-preset.ts';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../../domain/provider/llm-provider.port.ts';

export interface AgentCatalogCreateDeps {
  orgId: string;
  agents: AgentRegistryPort;
  providers: LlmProviderPort;
  models: LlmModelPort;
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
  if (await deps.agents.findByName(deps.orgId, name)) {
    throw new Error(`agent name taken in org: ${name}`);
  }
  const creator = await deps.agents.findById(deps.orgId, scope.agentId);
  const modelId = await resolveModelId(deps, input, creator?.modelId);
  const config = buildCatalogConfig(input);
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
    modelId,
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

function buildCatalogConfig(input: AgentCatalogCreateInput): Record<string, unknown> {
  const config: Record<string, unknown> = {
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
  if (input.model?.effort !== undefined) {
    config.effort = input.model.effort;
  }
  if (input.model?.generation !== undefined) {
    config.generation = input.model.generation;
  }
  return config;
}

function assertPacksShape(packs: unknown): void {
  const error = packsShapeError(packs);
  if (error !== null) {
    throw new Error(`invalid packs: ${error}`);
  }
}

async function resolveModelId(
  deps: AgentCatalogCreateDeps,
  input: AgentCatalogCreateInput,
  inheritedModelId: string | undefined,
): Promise<string> {
  if (input.model === undefined) {
    if (!inheritedModelId) {
      throw new Error('model is required: no model ref given and creator has no model');
    }
    return inheritedModelId;
  }
  const provider = await deps.providers.findByName(deps.orgId, input.model.provider);
  if (!provider) {
    throw new Error(`model provider not found: ${input.model.provider}`);
  }
  const model = await deps.models.findByProviderAndName(deps.orgId, provider.id, input.model.model);
  if (!model) {
    throw new Error(`model not found: ${input.model.provider}/${input.model.model}`);
  }
  return model.id;
}
