import type { PackAssignment } from 'harnesys';
import type { AgentPatch, AgentRecord } from '../../domain/agent/agent.ts';
import type { AgentChangeInsert, AgentChangeRecord } from '../../domain/agent/agent-change.ts';
import type { AgentCapabilitySnapshot } from '../../domain/agent/agent-change-gate.ts';
import { AgentChangeStorePort } from '../../domain/agent/agent-change-store.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { ToolPackResolverPort } from '../../domain/agent/tool-pack-resolver.port.ts';
import type { ApprovalRecord, ApprovalRequestDraft } from '../../domain/approval/approval.ts';
import type { OrgAuditPage } from '../../domain/fleet/org-audit.port.ts';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { MemoryActorStore } from '../actors/actor-directory.fixture.ts';
import type {
  ApprovalRequester,
  ApprovalRequestOutcome,
} from '../approvals/approval-request.service.ts';
import { AgentChangeSetService } from './agent-change-set.service.ts';

export { APPLIED_NOTE, PENDING_NOTE } from './agent-change-notes.ts';

export const ORG = 'org-1';
export const MODE_TOOLS: Record<string, string[]> = {
  narrow: ['a'],
  other: [],
  wide: ['a', 'b', 'c'],
};
export const CONTEXT = {
  orgId: ORG,
  callerAgentId: 'agent-1',
  runId: 'run-1',
  threadId: 'thread-1',
};

function unused(name: string): never {
  throw new Error(`${name} is not used by this spec`);
}

export function targetAgent(): AgentRecord {
  return {
    id: 'agent-1',
    orgId: ORG,
    name: 'SelfAdmin',
    role: 'worker',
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
    defaultRunDirectory: null,
    config: {
      selfAdministrationEnabled: true,
      modesJson: [
        { id: 'narrow', name: 'Narrow', tools: MODE_TOOLS.narrow ?? [] },
        { id: 'other', name: 'Other', tools: MODE_TOOLS.other ?? [] },
        { id: 'wide', name: 'Wide', tools: MODE_TOOLS.wide ?? [] },
      ],
    },
    hooks: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function profileTools(names: readonly string[]) {
  return names.map((name) => ({ name, exposure: 'direct' as const }));
}

export function snapshotOf(agent: AgentRecord): Promise<AgentCapabilitySnapshot> {
  const tools = agent.defaultModeId === null ? ['a', 'b'] : (MODE_TOOLS[agent.defaultModeId] ?? []);
  return Promise.resolve({
    tools: profileTools(tools),
    permissions: {},
    skills: [],
    budget: null,
    sourceIds: [],
    sourceLevels: {},
    secretNames: [],
    mcpServers: [],
    enabledPlugins: {},
    modeId: agent.defaultModeId,
    mode: null,
    exposureDefault: 'direct',
    grants: [],
    deadRefs: [],
    unverifiedTools: [],
    modeProfiles: [
      { id: 'default', tools: profileTools(['a', 'b']), skills: [], permissions: {} },
      ...Object.entries(MODE_TOOLS).map(([id, names]) => ({
        id,
        tools: profileTools(names),
        skills: [],
        permissions: {},
      })),
    ],
  });
}

export class FakeAgents extends AgentRegistryPort {
  rows: AgentRecord[];
  constructor(rows: AgentRecord[]) {
    super();
    this.rows = rows;
  }
  async list(): Promise<AgentRecord[]> {
    return [...this.rows];
  }
  async findById(_orgId: string, id: string): Promise<AgentRecord | undefined> {
    return this.rows.find((row) => row.id === id);
  }
  async findByName(_orgId: string, name: string): Promise<AgentRecord | undefined> {
    return this.rows.find((row) => row.name === name);
  }
  async insert(): Promise<AgentRecord> {
    return unused('insert');
  }
  async update(_orgId: string, id: string, patch: AgentPatch): Promise<AgentRecord> {
    const row = this.rows.find((item) => item.id === id);
    if (row === undefined) {
      throw new Error(`agent ${id} not found`);
    }
    const next: AgentRecord = { ...row, ...patch, config: patch.config ?? row.config };
    this.rows[this.rows.indexOf(row)] = next;
    return next;
  }
  async delete(): Promise<void> {
    unused('delete');
  }
}

export class FakeChanges extends AgentChangeStorePort {
  readonly rows: AgentChangeRecord[] = [];
  async insert(_orgId: string, change: AgentChangeInsert): Promise<AgentChangeRecord> {
    const rec: AgentChangeRecord = { ...change };
    this.rows.push(rec);
    return rec;
  }
  async get(): Promise<AgentChangeRecord | null> {
    return unused('get');
  }
  async list(): Promise<AgentChangeRecord[]> {
    return this.rows;
  }
  async listExpired(): Promise<AgentChangeRecord[]> {
    return [];
  }
  async lastSelfAppliedChange(_orgId: string, agentId: string): Promise<AgentChangeRecord | null> {
    for (let index = this.rows.length - 1; index >= 0; index -= 1) {
      const row = this.rows[index];
      if (
        row !== undefined &&
        row.agentId === agentId &&
        row.actorKind === 'agent' &&
        row.actorId === agentId &&
        row.status === 'applied'
      ) {
        return row;
      }
    }
    return null;
  }
  async transition(): Promise<AgentChangeRecord | null> {
    return unused('transition');
  }
}

export class FakeApprovals implements ApprovalRequester {
  readonly drafts: ApprovalRequestDraft[] = [];
  async request(_orgId: string, draft: ApprovalRequestDraft): Promise<ApprovalRequestOutcome> {
    this.drafts.push(draft);
    return { approval: { id: `approval-${this.drafts.length}` } as ApprovalRecord, created: true };
  }
}

export class FakeTransactions extends OrgTransactionPort {
  onEnter: (() => Promise<void>) | null = null;
  async runInTransaction<T>(_orgId: string, work: () => T | Promise<T>): Promise<T> {
    if (this.onEnter !== null) {
      await this.onEnter();
    }
    return await work();
  }
  afterCommit(): void {}
}

export class FakeAudit extends OrgAudit {
  async append(): Promise<void> {}
  async list(): Promise<OrgAuditPage> {
    return { items: [], total: 0 };
  }
}

export class FakeModes extends ModePresetRegistryPort {
  async list(): Promise<never[]> {
    return unused('modes.list');
  }
  async findById(): Promise<never> {
    return unused('modes.findById');
  }
  async insert(): Promise<never> {
    return unused('modes.insert');
  }
  async update(): Promise<never> {
    return unused('modes.update');
  }
  async delete(): Promise<never> {
    return unused('modes.delete');
  }
  async ensureSeeded(): Promise<never> {
    return unused('modes.ensureSeeded');
  }
}

export class FakeToolPacks extends ToolPackResolverPort {
  async resolve(): Promise<Record<string, PackAssignment>> {
    return unused('resolve');
  }
  async blockedTools(): Promise<string[]> {
    return unused('blockedTools');
  }
}

export interface Harness {
  service: AgentChangeSetService;
  agents: FakeAgents;
  changes: FakeChanges;
  approvals: FakeApprovals;
  transactions: FakeTransactions;
}

export type ThreadsStub = Pick<ThreadRepositoryPort, 'findById' | 'patch'>;

export function threadsWithMode(runMode: string | null): ThreadsStub {
  return {
    findById: async () => threadRecord(runMode),
    patch: async () => {
      return unused('threads.patch');
    },
  };
}

function threadRecord(runMode: string | null): ThreadRecord {
  return {
    id: 'thread-1',
    orgId: ORG,
    title: 'Thread',
    kind: 'chat',
    visibility: 'org',
    dmKey: null,
    autoReplyAgentId: null,
    policy: { version: 1 },
    lastThreadSeq: 0,
    conversationCount: 0,
    parentThreadId: null,
    forkAt: null,
    inheritedEventCount: 0,
    metadata: runMode === null ? {} : { runMode },
    runProfileId: null,
    runDirectory: null,
    workspaceRef: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

export function harness(threads?: ThreadsStub): Harness {
  const agents = new FakeAgents([targetAgent()]);
  const changes = new FakeChanges();
  const approvals = new FakeApprovals();
  const transactions = new FakeTransactions();
  const service = new AgentChangeSetService({
    orgId: ORG,
    agents,
    changes,
    approvals,
    cancelApproval: async () => {},
    actors: new MemoryActorStore(),
    modes: new FakeModes(),
    audit: new FakeAudit(),
    transactions,
    toolPacks: new FakeToolPacks(),
    snapshotOf,
    ...(threads === undefined ? {} : { threads }),
  });
  return { service, agents, changes, approvals, transactions };
}
