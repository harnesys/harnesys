import type { MachineOrgEntry, OrgSettings } from '@harnesys/contracts';
import { OrgSettingsSchema } from '@harnesys/contracts';
import type { ModelConcurrencyPort, ModelConcurrencySnapshot } from 'harnesys';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type { RunAdmissionUsage } from '../../domain/fleet/run-admission.port.ts';
import { RunAdmissionPort } from '../../domain/fleet/run-admission.port.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { ModelConcurrencyFactoryPort } from '../../domain/model-quota/model-concurrency-factory.port.ts';
import type { LlmModel, LlmProvider } from '../../domain/provider/llm-provider.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';

export const ORG_ID = 'org-capacity-spec';

function unused(): never {
  throw new Error('unused in capacity matrix spec');
}

export class FakeSettings extends OrgSettingsPort {
  constructor(private readonly maxConcurrentRuns: number | null) {
    super();
  }
  get(): never {
    return unused();
  }
  load(): Promise<OrgSettings> {
    return Promise.resolve(OrgSettingsSchema.parse({ maxConcurrentRuns: this.maxConcurrentRuns }));
  }
  set(): never {
    return unused();
  }
  evict(): void {}
}

export class FakeOrgStore extends OrgMachineStore {
  list(): never {
    return unused();
  }
  upsert(): void {}
  remove(): void {}
  getActive(): null {
    return null;
  }
  setActive(): void {}
  get(): MachineOrgEntry {
    return { orgId: ORG_ID, name: 'Acme', description: '', role: 'relay' };
  }
}

export class FakeBoards extends IssueBoardRepositoryPort {
  constructor(private readonly boards: IssueBoardRecord[]) {
    super();
  }
  listByOrg(): Promise<IssueBoardRecord[]> {
    return Promise.resolve(this.boards);
  }
  findById(): never {
    return unused();
  }
  insert(): never {
    return unused();
  }
  update(): never {
    return unused();
  }
  delete(): Promise<void> {
    return Promise.resolve();
  }
  addStatus(): never {
    return unused();
  }
  updateStatus(): never {
    return unused();
  }
  removeStatus(): never {
    return unused();
  }
  reorderStatuses(): never {
    return unused();
  }
  saveRule(): never {
    return unused();
  }
  removeRule(): never {
    return unused();
  }
  reorderRules(): never {
    return unused();
  }
}

export class FakeAgents extends AgentRegistryPort {
  constructor(private readonly agents: AgentRecord[]) {
    super();
  }
  list(): Promise<AgentRecord[]> {
    return Promise.resolve(this.agents);
  }
  findById(): never {
    return unused();
  }
  findByName(): never {
    return unused();
  }
  insert(): never {
    return unused();
  }
  update(): never {
    return unused();
  }
  delete(): Promise<void> {
    return Promise.resolve();
  }
}

export class FakeProviders extends LlmProviderPort {
  constructor(private readonly providers: LlmProvider[]) {
    super();
  }
  list(): Promise<LlmProvider[]> {
    return Promise.resolve(this.providers);
  }
  findById(): never {
    return unused();
  }
  findByName(): never {
    return unused();
  }
  insert(): never {
    return unused();
  }
  update(): never {
    return unused();
  }
  delete(): Promise<void> {
    return Promise.resolve();
  }
}

export class FakeModels extends LlmModelPort {
  constructor(private readonly byProvider: Map<string, LlmModel[]>) {
    super();
  }
  listByProvider(_orgId: string, providerId: string): Promise<LlmModel[]> {
    return Promise.resolve(this.byProvider.get(providerId) ?? []);
  }
  findById(): never {
    return unused();
  }
  findByProviderAndName(): never {
    return unused();
  }
  insert(): never {
    return unused();
  }
  update(): never {
    return unused();
  }
  delete(): Promise<void> {
    return Promise.resolve();
  }
}

export class FakeAdmission extends RunAdmissionPort {
  constructor(private readonly current: RunAdmissionUsage) {
    super();
  }
  admit(): never {
    return unused();
  }
  release(): Promise<void> {
    return Promise.resolve();
  }
  usage(): Promise<RunAdmissionUsage> {
    return Promise.resolve(this.current);
  }
  reconcile(): Promise<void> {
    return Promise.resolve();
  }
}

class FakeGate {
  constructor(private readonly current: ModelConcurrencySnapshot) {}
  acquire(): never {
    return unused();
  }
  release(): Promise<void> {
    return Promise.resolve();
  }
  snapshot(): Promise<ModelConcurrencySnapshot> {
    return Promise.resolve(this.current);
  }
  dispose(): void {}
}

export class FakeConcurrency extends ModelConcurrencyFactoryPort {
  constructor(private readonly current: ModelConcurrencySnapshot) {
    super();
  }
  forOrg(): ModelConcurrencyPort {
    return new FakeGate(this.current);
  }
}

export function board(overrides: Partial<IssueBoardRecord> = {}): IssueBoardRecord {
  return {
    id: 'board-1',
    orgId: ORG_ID,
    name: 'Delivery',
    description: '',
    color: '#000000',
    icon: 'square-kanban',
    status: 'active',
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    statuses: [
      { key: 'todo', label: 'Todo', category: 'backlog', order: 0, isEntry: true },
      { key: 'doing', label: 'Doing', category: 'started', order: 1, isEntry: false },
    ],
    rules: [],
    maxRunsPerStatus: 10,
    maxConcurrentRuns: null,
    ...overrides,
  };
}

export function agent(overrides: Partial<AgentRecord> = {}): AgentRecord {
  return {
    id: 'agent-1',
    orgId: ORG_ID,
    name: 'Coder',
    role: 'coder',
    instructions: '',
    budgetUsdDaily: null,
    level: 'top',
    parentId: null,
    departmentId: null,
    ownerActorId: null,
    executionProfileId: null,
    status: 'active',
    sharedSourceIds: [],
    sourceLevels: {},
    secretNames: [],
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    defaultModeId: null,
    config: { maxConcurrentRuns: 2 },
    hooks: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

export function provider(overrides: Partial<LlmProvider> = {}): LlmProvider {
  return {
    id: 'provider-1',
    orgId: ORG_ID,
    name: 'openrouter',
    driver: 'openrouter',
    apiUrl: null,
    apiKey: null,
    headers: {},
    enabled: true,
    maxConcurrent: 4,
    rateLimits: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

export function model(overrides: Partial<LlmModel> = {}): LlmModel {
  return {
    id: 'model-1',
    providerId: 'provider-1',
    name: 'gpt',
    kind: 'chat',
    metadata: { maxConcurrent: 2 },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

export function usage(overrides: Partial<RunAdmissionUsage> = {}): RunAdmissionUsage {
  return {
    organization: 3,
    boards: new Map([['board-1', 2]]),
    columns: new Map([['board-1:doing', 2]]),
    agents: new Map([['agent-1', 1]]),
    queued: 1,
    ...overrides,
  };
}
