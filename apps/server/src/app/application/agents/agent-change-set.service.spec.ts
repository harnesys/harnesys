import { describe, expect, test } from 'bun:test';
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
import { MemoryActorStore } from '../actors/actor-directory.fixture.ts';
import type {
  ApprovalRequester,
  ApprovalRequestOutcome,
} from '../approvals/approval-request.service.ts';
import { AgentChangeSetService } from './agent-change-set.service.ts';

const ORG = 'org-1';
const APPLIED_NOTE =
  "applied to the agent's stored configuration; this run keeps its current toolset; the change takes effect from the next run";
const PENDING_NOTE =
  'pending owner approval; nothing has been applied yet; once approved the change takes effect from the next run after approval';
const MODE_TOOLS: Record<string, string[]> = { narrow: ['a'], other: [], wide: ['a', 'b', 'c'] };
const CONTEXT = {
  orgId: ORG,
  callerAgentId: 'agent-1',
  runId: 'run-1',
  threadId: 'thread-1',
};

function unused(name: string): never {
  throw new Error(`${name} is not used by this spec`);
}

function targetAgent(): AgentRecord {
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

function snapshotOf(agent: AgentRecord): Promise<AgentCapabilitySnapshot> {
  const tools = agent.defaultModeId === null ? ['a', 'b'] : (MODE_TOOLS[agent.defaultModeId] ?? []);
  return Promise.resolve({
    tools: tools.map((name) => ({ name, exposure: 'direct' as const })),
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
  });
}

class FakeAgents extends AgentRegistryPort {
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

class FakeChanges extends AgentChangeStorePort {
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

class FakeApprovals implements ApprovalRequester {
  readonly drafts: ApprovalRequestDraft[] = [];
  async request(_orgId: string, draft: ApprovalRequestDraft): Promise<ApprovalRequestOutcome> {
    this.drafts.push(draft);
    return { approval: { id: `approval-${this.drafts.length}` } as ApprovalRecord, created: true };
  }
}

class FakeTransactions extends OrgTransactionPort {
  async runInTransaction<T>(_orgId: string, work: () => T | Promise<T>): Promise<T> {
    return await work();
  }
  afterCommit(): void {}
}

class FakeAudit extends OrgAudit {
  async append(): Promise<void> {}
  async list(): Promise<OrgAuditPage> {
    return { items: [], total: 0 };
  }
}

class FakeModes extends ModePresetRegistryPort {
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

class FakeToolPacks extends ToolPackResolverPort {
  async resolve(): Promise<Record<string, PackAssignment>> {
    return unused('resolve');
  }
  async blockedTools(): Promise<string[]> {
    return unused('blockedTools');
  }
}

interface Harness {
  service: AgentChangeSetService;
  agents: FakeAgents;
  changes: FakeChanges;
  approvals: FakeApprovals;
}

function harness(
  threadRunMode?: (orgId: string, threadId: string) => Promise<string | null>,
): Harness {
  const agents = new FakeAgents([targetAgent()]);
  const changes = new FakeChanges();
  const approvals = new FakeApprovals();
  const service = new AgentChangeSetService({
    orgId: ORG,
    agents,
    changes,
    approvals,
    cancelApproval: async () => {},
    actors: new MemoryActorStore(),
    modes: new FakeModes(),
    audit: new FakeAudit(),
    transactions: new FakeTransactions(),
    toolPacks: new FakeToolPacks(),
    snapshotOf,
    ...(threadRunMode === undefined ? {} : { threadRunMode }),
  });
  return { service, agents, changes, approvals };
}

describe('AgentChangeSetService effectiveFrom', () => {
  test('applied self-narrow reports next-run and never claims the current run', async () => {
    const h = harness();
    const result = await h.service.request(CONTEXT, {
      agentId: 'agent-1',
      changes: { modeId: 'narrow' },
      reason: 'focus down',
    });
    expect(result.status).toBe('applied');
    expect(result.effectiveFrom).toBe('next-run');
    expect(result.note).toBe(APPLIED_NOTE);
    expect(h.approvals.drafts).toHaveLength(0);
  });

  test('pending self-expansion reports after-approval', async () => {
    const h = harness();
    const result = await h.service.request(CONTEXT, {
      agentId: 'agent-1',
      changes: { modeId: 'wide' },
      reason: 'need more',
    });
    expect(result.status).toBe('pending_approval');
    expect(result.effectiveFrom).toBe('after-approval');
    expect(result.note).toBe(PENDING_NOTE);
    expect(result.approvalId).toBe('approval-1');
    expect(h.changes.rows.some((row) => row.status === 'pending_approval')).toBe(true);
  });
});

describe('AgentChangeSetService self-revert fast path', () => {
  test('an exact undo of the last self-applied change applies without approval and records revertOf', async () => {
    const h = harness();
    const narrow = await h.service.request(CONTEXT, {
      agentId: 'agent-1',
      changes: { modeId: 'narrow' },
      reason: 'focus down',
    });
    const undo = await h.service.request(CONTEXT, {
      agentId: 'agent-1',
      changes: { modeId: null },
      reason: 'undo the narrowing',
    });
    expect(undo.status).toBe('applied');
    expect(undo.effectiveFrom).toBe('next-run');
    expect(undo.note).toBe(`reverts change ${narrow.changeId}; ${APPLIED_NOTE}`);
    expect(h.approvals.drafts).toHaveLength(0);
    expect(h.changes.rows.every((row) => row.status === 'applied')).toBe(true);
    expect(h.changes.rows[1]?.revertOf).toBe(narrow.changeId);
    expect(await h.agents.findById(ORG, 'agent-1')).toMatchObject({ defaultModeId: null });
  });

  test('a foreign edit after the narrowing puts the undo back behind approval', async () => {
    const h = harness();
    await h.service.request(CONTEXT, {
      agentId: 'agent-1',
      changes: { modeId: 'narrow' },
      reason: 'focus down',
    });
    await h.agents.update(ORG, 'agent-1', { defaultModeId: 'other' });
    const undo = await h.service.request(CONTEXT, {
      agentId: 'agent-1',
      changes: { modeId: null },
      reason: 'undo the narrowing',
    });
    expect(undo.status).toBe('pending_approval');
    expect(undo.effectiveFrom).toBe('after-approval');
    expect(h.approvals.drafts).toHaveLength(1);
    expect(h.changes.rows.every((row) => row.revertOf === null)).toBe(true);
  });
});

const noOpInput = {
  agentId: 'agent-1',
  changes: { modeId: null },
  reason: 'get my tools back',
};

describe('AgentChangeSetService no-op change set message', () => {
  test('names the thread mode binding when the thread binds a run mode', async () => {
    const h = harness(async () => 'focused');
    await expect(h.service.request(CONTEXT, noOpInput)).rejects.toThrow(
      'your agent-level mode is already none; this thread binds mode "focused" via thread settings — change it in the thread, not via agent_change_set',
    );
  });

  test('falls back to the stored-mode hint without a thread binding', async () => {
    await expect(harness(async () => null).service.request(CONTEXT, noOpInput)).rejects.toThrow(
      "agent change set does not modify the agent (changes.modeId equals the agent's stored mode)",
    );
    await expect(harness().service.request(CONTEXT, noOpInput)).rejects.toThrow(
      "agent change set does not modify the agent (changes.modeId equals the agent's stored mode)",
    );
  });
});
