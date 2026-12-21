import { Injectable } from '@harnesys/brix';
import type {
  AgentPresetBody,
  AgentPublic,
  CreateAgentBody,
  CreateAgentFromPresetBody,
} from '@harnesys/contracts';
import { AgentValidationException } from '../../domain/agent/agent.error.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { PresetNotFoundException } from '../../domain/presets/preset.error.ts';
import { PresetCatalogPort } from '../../domain/presets/preset-catalog.port.ts';
import { uniqueAgentName } from './agent.helpers.ts';
import { validateModeDefinitions } from './agent-change-modes.ts';
import { CreateAgentUseCase } from './create-agent.use-case.ts';
import { DEFAULT_REACT_BUDGET } from './react-preset.ts';

export interface CreateAgentFromPresetRequest {
  orgId: string;
  body: CreateAgentFromPresetBody;
  principal?: Principal | null;
}

@Injectable()
export class CreateAgentFromPresetUseCase {
  constructor(
    private readonly catalog: PresetCatalogPort,
    private readonly agents: AgentRegistryPort,
    private readonly createAgent: CreateAgentUseCase,
  ) {}

  async execute(request: CreateAgentFromPresetRequest): Promise<AgentPublic> {
    const preset = await this.loadPreset(request.body.presetId);

    const parentId = request.body.parentId ?? null;
    return await this.createAgent.execute({
      orgId: request.orgId,
      body: await this.buildBody(request.orgId, preset, parentId, request.body),
      principal: request.principal ?? null,
    });
  }

  private async loadPreset(presetId: string): Promise<AgentPresetBody> {
    const detail = await this.catalog.get('agent', presetId);
    if (detail?.kind !== 'agent') {
      throw new PresetNotFoundException(presetId);
    }
    return detail.body;
  }

  private async buildBody(
    orgId: string,
    preset: AgentPresetBody,
    parentId: string | null,
    request: CreateAgentFromPresetBody,
  ): Promise<CreateAgentBody> {
    const name = await uniqueAgentName(
      this.agents,
      orgId,
      parentId ? preset.name : request.name?.trim() || preset.name,
    );
    return presetToCreateBody(preset, name, parentId);
  }
}

export function presetToCreateBody(
  preset: AgentPresetBody,
  name: string,
  parentId: string | null,
): CreateAgentBody {
  const budget = preset.budget ?? DEFAULT_REACT_BUDGET;
  const modes = preset.modes !== undefined ? normalizePresetModes(preset.modes) : undefined;
  return {
    name,
    role: preset.role,
    instructions: preset.instructions,
    level: parentId ? 'delegate' : 'top',
    parentId,
    skills: preset.skills ?? [],
    ...(preset.tools !== undefined ? { tools: preset.tools } : {}),
    mcpServers: preset.mcpServers ?? [],
    ...presetAgentConfigFields(preset),
    config: {
      ...(preset.graph !== undefined ? { graphJson: preset.graph } : {}),
      budgetJson: budget,
      ...(preset.capabilities !== undefined
        ? { capabilitiesJson: preset.capabilities, capabilitiesExplicit: true }
        : {}),
      ...(preset.permissions !== undefined ? { permissionsJson: preset.permissions } : {}),
      ...(preset.color !== undefined ? { color: preset.color } : {}),
      ...(modes !== undefined ? { modesJson: modes } : {}),
      ...(preset.toolOutput !== undefined ? { toolOutput: preset.toolOutput } : {}),
    },
  };
}

function presetAgentConfigFields(preset: AgentPresetBody): Partial<CreateAgentBody> {
  return {
    ...(preset.defaultModeId !== undefined ? { defaultModeId: preset.defaultModeId } : {}),
    ...(preset.selfAdministrationEnabled !== undefined
      ? { selfAdministrationEnabled: preset.selfAdministrationEnabled }
      : {}),
    ...(preset.exposure !== undefined ? { exposure: preset.exposure } : {}),
    ...(preset.exposureDefault !== undefined ? { exposureDefault: preset.exposureDefault } : {}),
  };
}

function normalizePresetModes(modes: unknown) {
  try {
    return validateModeDefinitions(modes);
  } catch (error) {
    if (error instanceof AgentValidationException) {
      throw new AgentValidationException(`invalid preset modes: ${error.message}`);
    }
    throw error;
  }
}
