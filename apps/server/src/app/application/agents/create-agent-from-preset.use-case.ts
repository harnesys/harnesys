import { Injectable } from '@harnesys/brix';
import type { AgentPublic, CreateAgentFromPresetBody } from '@harnesys/contracts';
import { AgentValidationException } from '../../domain/agent/agent.error.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { PresetNotFoundException } from '../../domain/presets/preset.error.ts';
import { PresetCatalogPort } from '../../domain/presets/preset-catalog.port.ts';
import { ImportAgentBundleUseCase } from './import-agent-bundle.use-case.ts';

export interface CreateAgentFromPresetRequest {
  orgId: string;
  body: CreateAgentFromPresetBody;
  principal?: Principal | null;
}

@Injectable()
export class CreateAgentFromPresetUseCase {
  constructor(
    private readonly catalog: PresetCatalogPort,
    private readonly importPreset: ImportAgentBundleUseCase,
  ) {}

  async execute(request: CreateAgentFromPresetRequest): Promise<AgentPublic> {
    const detail = await this.catalog.get('agent', request.body.presetId);
    if (detail?.kind !== 'agent') {
      throw new PresetNotFoundException(request.body.presetId);
    }
    const result = await this.importPreset.execute({
      orgId: request.orgId,
      principal: request.principal ?? null,
      bundle: detail.body,
      ...(request.body.name !== undefined ? { name: request.body.name } : {}),
      ...(request.body.parentId !== undefined ? { parentId: request.body.parentId } : {}),
    });
    const root = result.agents.find((agent: AgentPublic) => agent.id === result.rootAgentId);
    if (root === undefined) {
      throw new AgentValidationException('preset import created no root agent');
    }
    return root;
  }
}
