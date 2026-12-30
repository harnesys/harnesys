import type { CatalogItem, PresetDetail, PresetKind } from '@harnesys/contracts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import type {
  ExecutionProfileRecord,
  ProfileUsage,
} from '../../domain/execution-profile/execution-profile.ts';
import type {
  ModePresetInsert,
  ModePresetPatch,
  ModePresetRecord,
} from '../../domain/mode-presets/mode-preset.ts';
import { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
import { PresetCatalogPort } from '../../domain/presets/preset-catalog.port.ts';
import type { LlmModel } from '../../domain/provider/llm-provider.port.ts';
import { LlmModelPort } from '../../domain/provider/llm-provider.port.ts';

export class FakePresetCatalog extends PresetCatalogPort {
  readonly items = new Map<string, PresetDetail>();

  async list(): Promise<CatalogItem[]> {
    return [...this.items.values()].map((detail) => detail);
  }

  async listDetailed(): Promise<PresetDetail[]> {
    return [...this.items.values()];
  }

  async get(kind: PresetKind, id: string): Promise<PresetDetail | null> {
    const found = this.items.get(id);
    return found && found.kind === kind ? found : null;
  }
}

export class FakeAgents extends AgentRegistryPort {
  readonly items = new Map<string, AgentRecord>();

  async list(orgId: string): Promise<AgentRecord[]> {
    return [...this.items.values()].filter((record) => record.orgId === orgId);
  }

  async findById(orgId: string, id: string): Promise<AgentRecord | undefined> {
    return (await this.list(orgId)).find((record) => record.id === id);
  }

  async findByName(orgId: string, name: string): Promise<AgentRecord | undefined> {
    return (await this.list(orgId)).find((record) => record.name === name);
  }

  async insert(rec: AgentRecord): Promise<AgentRecord> {
    this.items.set(rec.id, rec);
    return rec;
  }

  async update(): Promise<AgentRecord> {
    throw new Error('not implemented');
  }

  async delete(_orgId: string, id: string): Promise<void> {
    this.items.delete(id);
  }
}

export class FakeModePresets extends ModePresetRegistryPort {
  async list(): Promise<ModePresetRecord[]> {
    return [];
  }

  async findById(): Promise<ModePresetRecord | undefined> {
    return undefined;
  }

  async insert(_rec: ModePresetInsert): Promise<ModePresetRecord> {
    throw new Error('not implemented');
  }

  async update(_orgId: string, _id: string, _patch: ModePresetPatch): Promise<ModePresetRecord> {
    throw new Error('not implemented');
  }

  async delete(): Promise<void> {}
  async ensureSeeded(): Promise<void> {}
}

export class FakeModels extends LlmModelPort {
  constructor(private readonly ids: string[]) {
    super();
  }

  async list(): Promise<LlmModel[]> {
    return this.ids.map(toModel);
  }

  async listByProvider(): Promise<LlmModel[]> {
    return this.list();
  }

  async findById(_orgId: string, id: string): Promise<LlmModel | undefined> {
    return this.ids.includes(id) ? toModel(id) : undefined;
  }

  async findByProviderAndName(): Promise<LlmModel | undefined> {
    return undefined;
  }

  async insert(): Promise<LlmModel> {
    throw new Error('not implemented');
  }

  async update(): Promise<LlmModel> {
    throw new Error('not implemented');
  }

  async delete(): Promise<void> {}
}

function toModel(id: string): LlmModel {
  return {
    id,
    providerId: 'provider-1',
    name: id,
    kind: 'chat',
    metadata: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

export class FakeProfiles extends ExecutionProfilePort {
  async list(): Promise<ExecutionProfileRecord[]> {
    return [];
  }

  async findById(): Promise<ExecutionProfileRecord | undefined> {
    return undefined;
  }

  async findByName(): Promise<ExecutionProfileRecord | undefined> {
    return undefined;
  }

  async insert(): Promise<ExecutionProfileRecord> {
    throw new Error('not implemented');
  }

  async update(): Promise<ExecutionProfileRecord> {
    throw new Error('not implemented');
  }

  async setNodes(): Promise<ExecutionProfileRecord> {
    throw new Error('not implemented');
  }

  async removeNodeFromAll(): Promise<void> {}
  async getDefault(): Promise<string | undefined> {
    return undefined;
  }

  async setDefault(): Promise<void> {}
  async getDefaultHostSandboxMode(): Promise<'off'> {
    return 'off';
  }
  async setDefaultHostSandboxMode(): Promise<void> {}
  async delete(): Promise<void> {}

  async ensureLocalDefault(): Promise<ExecutionProfileRecord> {
    throw new Error('not implemented');
  }

  async countUsage(): Promise<ProfileUsage> {
    throw new Error('not implemented');
  }
}
