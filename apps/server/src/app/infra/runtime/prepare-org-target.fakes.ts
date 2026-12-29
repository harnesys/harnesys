import type { AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { type HostConfig, MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import type { ModePresetPatch, ModePresetRecord } from '../../domain/mode-presets/mode-preset.ts';
import { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
import type {
  LlmModel,
  LlmModelInsert,
  LlmModelPatch,
  LlmProvider,
  LlmProviderInsert,
  LlmProviderPatch,
} from '../../domain/provider/llm-provider.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import type {
  ResolvedSourceLocation,
  ResolveSourceLocationInput,
} from '../../domain/source/source-location.port.ts';
import { SourceLocationPort } from '../../domain/source/source-location.port.ts';
import type { SourceRecord } from '../../domain/source/source-registry.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import type { ThreadActiveRun, ThreadRecord } from '../../domain/thread/thread.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';

export function notUsed(): never {
  throw new Error('not used');
}

export class StubMachineConfig extends MachineConfigPort {
  get(): HostConfig {
    return { id: 'host-1', name: 'host', listen: '', token: '' };
  }

  set(): void {}
}

export class MemoryThreads extends ThreadRepositoryPort {
  thread: ThreadRecord | undefined;

  async listByOrg(): Promise<ThreadRecord[]> {
    return [];
  }

  async listActiveRuns(): Promise<ThreadActiveRun[]> {
    return [];
  }

  async findActiveRun(): Promise<ThreadActiveRun | undefined> {
    return undefined;
  }

  async findById(): Promise<ThreadRecord | undefined> {
    return this.thread;
  }

  async findByDmKey(): Promise<ThreadRecord | undefined> {
    return undefined;
  }

  async findLatestChatWithAgent(): Promise<ThreadRecord | undefined> {
    return undefined;
  }

  async insert(rec: ThreadRecord): Promise<ThreadRecord> {
    this.thread = rec;
    return rec;
  }

  async patch(): Promise<ThreadRecord> {
    return notUsed();
  }

  async updateTitle(): Promise<ThreadRecord> {
    return notUsed();
  }

  async touch(): Promise<void> {}

  async delete(): Promise<void> {}

  async deleteByAgent(): Promise<void> {}

  async listByIssue(): Promise<ThreadRecord[]> {
    return [];
  }

  async findByIssueAndAgent(): Promise<ThreadRecord | undefined> {
    return undefined;
  }

  async threadIdsWithRuns(): Promise<Set<string>> {
    return new Set();
  }

  async threadHasRuns(_orgId: string, threadId: string): Promise<boolean> {
    return (await this.threadIdsWithRuns()).has(threadId);
  }

  async lockForDeletion(): Promise<void> {}
}

export class MemoryAgents extends AgentRegistryPort {
  agent: AgentRecord | undefined;
  byId = new Map<string, AgentRecord>();

  async list(): Promise<AgentRecord[]> {
    if (this.byId.size > 0) {
      return [...this.byId.values()];
    }
    return this.agent === undefined ? [] : [this.agent];
  }

  async findById(_orgId: string, id: string): Promise<AgentRecord | undefined> {
    return this.byId.size > 0 ? this.byId.get(id) : this.agent;
  }

  async findByName(): Promise<AgentRecord | undefined> {
    return this.agent;
  }

  async insert(rec: AgentRecord): Promise<AgentRecord> {
    this.agent = rec;
    return rec;
  }

  async update(_orgId: string, _id: string, patch: Partial<AgentRecord>): Promise<AgentRecord> {
    if (!this.agent) {
      throw new Error('missing agent');
    }
    this.agent = { ...this.agent, ...patch };
    return this.agent;
  }

  async delete(): Promise<void> {
    this.agent = undefined;
  }
}

export class MemoryModes extends ModePresetRegistryPort {
  preset: ModePresetRecord | undefined;

  async list(): Promise<ModePresetRecord[]> {
    return this.preset ? [this.preset] : [];
  }

  async findById(): Promise<ModePresetRecord | undefined> {
    return this.preset;
  }

  async insert(rec: ModePresetRecord): Promise<ModePresetRecord> {
    this.preset = rec;
    return rec;
  }

  async update(_orgId: string, _id: string, patch: ModePresetPatch): Promise<ModePresetRecord> {
    if (!this.preset) {
      throw new Error('missing preset');
    }
    const { tools: patchTools, ...rest } = patch;
    const tools = patchTools === null ? undefined : patchTools;
    this.preset = { ...this.preset, ...rest, tools };
    return this.preset;
  }

  async delete(): Promise<void> {
    this.preset = undefined;
  }

  async ensureSeeded(): Promise<void> {}
}

export class StubSources extends SourceRegistryPort {
  async list(): Promise<SourceRecord[]> {
    return [];
  }

  async findById(): Promise<SourceRecord | null> {
    return null;
  }

  async findBySourceId(): Promise<SourceRecord | null> {
    return null;
  }

  async findDefaultSource(): Promise<SourceRecord | null> {
    return null;
  }

  async setDefaultSource(): Promise<void> {}

  async insert(): Promise<void> {}

  async updateVisibility(): Promise<void> {}

  async updateName(): Promise<void> {}

  async updateDistribution(): Promise<void> {}

  async updateVcs(): Promise<void> {}

  async updateAvailability(): Promise<void> {}

  async updateLspJson(): Promise<void> {}

  async updateFingerprint(): Promise<void> {}

  async remove(): Promise<void> {}
}

export class StubSourceLocation extends SourceLocationPort {
  constructor(private readonly root: string) {
    super();
  }

  async resolve(input: ResolveSourceLocationInput): Promise<ResolvedSourceLocation> {
    return {
      sourceId: input.sourceId,
      hostId: input.hostId,
      absoluteRoot: this.root,
      pathKind: input.worktreeId === undefined ? 'source' : 'worktree',
      worktreeId: input.worktreeId ?? null,
    };
  }
}

export class MemoryProviders extends LlmProviderPort {
  provider: LlmProvider | undefined = {
    id: 'provider-1',
    orgId: 'org-1',
    name: 'test-provider',
    driver: 'test',
    apiUrl: null,
    apiKey: null,
    headers: {},
    enabled: true,
    maxConcurrent: null,
    rateLimits: null,
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
  };

  async list(): Promise<LlmProvider[]> {
    return this.provider ? [this.provider] : [];
  }

  async findById(): Promise<LlmProvider | undefined> {
    return this.provider;
  }

  async findByName(): Promise<LlmProvider | undefined> {
    return this.provider;
  }

  async insert(rec: LlmProviderInsert): Promise<LlmProvider> {
    this.provider = rec;
    return rec;
  }

  async update(_orgId: string, _id: string, patch: LlmProviderPatch): Promise<LlmProvider> {
    if (!this.provider) {
      throw new Error('missing provider');
    }
    this.provider = { ...this.provider, ...patch };
    return this.provider;
  }

  async delete(): Promise<void> {
    this.provider = undefined;
  }
}

export class MemoryModels extends LlmModelPort {
  model: LlmModel | undefined = {
    id: 'model-1',
    providerId: 'provider-1',
    name: 'test-model',
    kind: 'chat',
    metadata: null,
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
  };

  async listByProvider(): Promise<LlmModel[]> {
    return this.model ? [this.model] : [];
  }

  async findById(): Promise<LlmModel | undefined> {
    return this.model;
  }

  async findByProviderAndName(): Promise<LlmModel | undefined> {
    return this.model;
  }

  async insert(_orgId: string, rec: LlmModelInsert): Promise<LlmModel> {
    this.model = rec;
    return rec;
  }

  async update(_orgId: string, _id: string, patch: LlmModelPatch): Promise<LlmModel> {
    if (!this.model) {
      throw new Error('missing model');
    }
    this.model = { ...this.model, ...patch };
    return this.model;
  }

  async delete(): Promise<void> {
    this.model = undefined;
  }
}
