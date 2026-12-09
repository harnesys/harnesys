import { describe, expect, test } from 'bun:test';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { ApprovalValidationException } from '../../domain/approval/approval.error.ts';
import type { ApprovalDecideInput, ApprovalRecord } from '../../domain/approval/approval.ts';
import { ApprovalApplyPort } from '../../domain/approval/approval-apply.port.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import type { PermissionRuleRecord } from '../../domain/permissions/permission-rule-store.port.ts';
import { APPROVAL_TEST_ACTING, StubApprovalAuthority } from './approval-authority.fakes.ts';
import {
  MemoryApprovalEvents,
  MemoryPermissionRules,
  StubEventClaims,
  StubFileRules,
  StubMachineConfig,
  StubNodeCommands,
  StubSourceLocation,
  silentLogger,
} from './approval-fakes.ts';
import { AgentsStub, ModesStub } from './approval-registry-fakes.ts';
import { ApprovalApplyRegistry } from './approval-apply.registry.ts';
import { DecideApprovalUseCase } from './decide-approval.use-case.ts';
import { StubFleetHub } from './fleet-hub-fakes.ts';
import { StubLocalExecutor } from './local-executor-fakes.ts';

function approvalRow(): ApprovalRecord {
  return {
    id: 'approval-1',
    runId: 'run-1',
    agentId: 'agent-1',
    threadId: null,
    interruptId: 'int-1',
    kind: 'tool',
    question: 'run bun test?',
    options: ['approve', 'approve_once', 'deny'],
    context: { source: 'permission' },
    status: 'pending',
    targetActorId: 'actor-1',
    decidedBy: null,
    decidedByActorId: null,
    decidedAt: null,
    decisionSeq: 0,
    resumeState: 'pending',
    createdAt: new Date(0).toISOString(),
  };
}

function agentRecord(): AgentRecord {
  return {
    id: 'agent-1',
    orgId: 'org-1',
    name: 'coder',
    role: 'coder',
    instructions: 'code',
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
    config: {},
    hooks: [],
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
  };
}

class StoreStub extends ApprovalStorePort {
  row: ApprovalRecord | null = approvalRow();
  readonly decided: string[] = [];
  readonly decidedByActorIds: Array<string | null> = [];
  async request(): Promise<{ id: string; created: boolean }> {
    throw new Error('not used');
  }
  async decide(
    _orgId: string,
    input: ApprovalDecideInput,
  ): Promise<{ winner: boolean; status: 'approved' | 'denied' }> {
    this.decided.push(input.approvalId);
    this.decidedByActorIds.push(input.decidedByActorId);
    if (this.row) {
      this.row = {
        ...this.row,
        status: 'approved',
        decidedBy: input.surface,
        decidedAt: new Date(0).toISOString(),
      };
    }
    return { winner: true, status: 'approved' };
  }
  async list(): Promise<ApprovalRecord[]> {
    return [];
  }
  async get(): Promise<ApprovalRecord | null> {
    return this.row;
  }
  async getByRunInterrupt(): Promise<ApprovalRecord | null> {
    return null;
  }
  async markRunCancelled(): Promise<ApprovalRecord[]> {
    return [];
  }
  async listResumable(): Promise<ApprovalRecord[]> {
    return [];
  }
  async markResumeApplied(): Promise<ApprovalRecord | null> {
    return null;
  }
  async markResumeCancelled(): Promise<ApprovalRecord | null> {
    return null;
  }
}

function build(): {
  useCase: DecideApprovalUseCase;
  store: StoreStub;
  rules: MemoryPermissionRules;
  agents: AgentsStub;
  modes: ModesStub;
} {
  const store = new StoreStub();
  const rules = new MemoryPermissionRules();
  const agents = new AgentsStub();
  agents.agent = agentRecord();
  const modes = new ModesStub();
  const fileRules = new StubFileRules();
  const useCase = new DecideApprovalUseCase(
    store,
    new MemoryApprovalEvents(),
    new StubApprovalAuthority(),
    rules,
    new StubLocalExecutor(),
    new StubEventClaims(),
    new StubNodeCommands(),
    new StubFleetHub(),
    agents,
    modes,
    fileRules,
    new StubMachineConfig(),
    new StubSourceLocation(),
    silentLogger(),
  );
  return { useCase, store, rules, agents, modes };
}

function shellRowsOf(rules: MemoryPermissionRules): PermissionRuleRecord[] {
  return rules.rows.filter(
    (row) => row.kind === 'shell-cmd' && row.agentId === 'agent-1' && row.effect === 'allow',
  );
}

describe('DecideApprovalUseCase rule persistence', () => {
  test('approve with agent rule records a shell command rule', async () => {
    const { useCase, store, rules, agents, modes } = build();
    const result = await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: {
        decision: 'approve',
        surface: 'web',
        rule: { kind: 'program', pattern: 'bun *', target: 'agent' },
      },
    });
    expect(result.winner).toBe(true);
    expect(store.decidedByActorIds).toEqual(['actor-1']);
    expect(shellRowsOf(rules).map((row) => row.pattern)).toEqual(['bun *']);
    expect(shellRowsOf(rules)[0]?.decidedBy).toBe('web');
    expect(agents.updates).toHaveLength(0);
    expect(modes.updates).toHaveLength(0);
  });

  test('duplicate pattern is not duplicated', async () => {
    const { useCase, rules } = build();
    await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: {
        decision: 'approve',
        surface: 'web',
        rule: { kind: 'exact', pattern: 'git status', target: 'agent' },
      },
    });
    expect(rules.rows).toHaveLength(1);
  });

  test('floor pattern throws and persists nothing', async () => {
    const { useCase, store, rules, agents, modes } = build();
    const promise = useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: {
        decision: 'approve',
        surface: 'web',
        rule: { kind: 'prefix', pattern: 'rm -rf /*', target: 'agent' },
      },
    });
    await expect(promise).rejects.toBeInstanceOf(ApprovalValidationException);
    expect(store.decided).toHaveLength(0);
    expect(rules.rows).toHaveLength(0);
    expect(agents.updates).toHaveLength(0);
    expect(modes.updates).toHaveLength(0);
  });

  test('approve_once with a rule persists nothing', async () => {
    const { useCase, rules, agents, modes } = build();
    const result = await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: {
        decision: 'approve_once',
        surface: 'web',
        rule: { kind: 'program', pattern: 'bun *', target: 'agent' },
      },
    });
    expect(result.winner).toBe(true);
    expect(rules.rows).toHaveLength(0);
    expect(agents.updates).toHaveLength(0);
    expect(modes.updates).toHaveLength(0);
  });

  test('deny with a rule persists nothing', async () => {
    const { useCase, rules, agents, modes } = build();
    await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: {
        decision: 'deny',
        surface: 'web',
        rule: { kind: 'program', pattern: 'bun *', target: 'agent' },
      },
    });
    expect(rules.rows).toHaveLength(0);
    expect(agents.updates).toHaveLength(0);
    expect(modes.updates).toHaveLength(0);
  });

  test('global rule lands org-wide with a default mode', async () => {
    const { useCase, rules, agents, modes } = build();
    agents.agent = agents.agent
      ? { ...agents.agent, defaultModeId: 'plan', defaultRunDirectory: null }
      : agents.agent;
    const result = await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: {
        decision: 'approve',
        surface: 'web',
        rule: { kind: 'program', pattern: 'bun *', target: 'global' },
      },
    });
    expect(result.winner).toBe(true);
    expect(rules.rows.map((row) => row.agentId)).toEqual([null]);
    expect(modes.updates).toHaveLength(0);
    expect(agents.updates).toHaveLength(0);
  });

  test('global rule falls back to the agent without a default mode', async () => {
    const { useCase, rules, agents, modes } = build();
    await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: {
        decision: 'approve',
        surface: 'web',
        rule: { kind: 'program', pattern: 'bun *', target: 'global' },
      },
    });
    expect(rules.rows.map((row) => row.agentId)).toEqual(['agent-1']);
    expect(modes.updates).toHaveLength(0);
    expect(agents.updates).toHaveLength(0);
  });
});

describe('DecideApprovalUseCase operation persistence', () => {
  function withOps(store: StoreStub): void {
    if (store.row) {
      store.row = { ...store.row, context: { source: 'permission', ops: ['network'] } };
    }
  }

  test('approve with always scope records the operation rule', async () => {
    const { useCase, store, rules, agents } = build();
    withOps(store);
    const result = await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: { decision: 'approve', surface: 'web', scope: 'always' },
    });
    expect(result.winner).toBe(true);
    expect(await rules.hasOperation('org-1', 'agent-1', 'network')).toBe(true);
    expect(rules.rows[0]?.decidedBy).toBe('web');
    expect(agents.updates).toHaveLength(0);
  });

  test('approve without scope stays ephemeral', async () => {
    const { useCase, store, rules } = build();
    withOps(store);
    await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: { decision: 'approve', surface: 'web' },
    });
    expect(rules.rows).toHaveLength(0);
  });

  test('run scope keeps the gate ephemeral', async () => {
    const { useCase, store, rules } = build();
    withOps(store);
    await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: { decision: 'approve', surface: 'web', scope: 'run' },
    });
    expect(rules.rows).toHaveLength(0);
  });

  test('approve_once never persists', async () => {
    const { useCase, store, rules } = build();
    withOps(store);
    await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: { decision: 'approve_once', surface: 'web' },
    });
    expect(rules.rows).toHaveLength(0);
  });
});

class StubAgentChangeApply extends ApprovalApplyPort {
  readonly kind = 'agent_change' as const;
  readonly approved: string[] = [];
  readonly denied: string[] = [];
  async assertDecidable(): Promise<void> {}
  async applyApproved(_orgId: string, approval: ApprovalRecord): Promise<void> {
    this.approved.push(approval.id);
  }
  async applyDenied(_orgId: string, approval: ApprovalRecord): Promise<void> {
    this.denied.push(approval.id);
  }
}

function buildAgentChange(): {
  useCase: DecideApprovalUseCase;
  store: StoreStub;
  executor: StubLocalExecutor;
  handler: StubAgentChangeApply;
} {
  const store = new StoreStub();
  store.row = {
    ...approvalRow(),
    kind: 'agent_change',
    threadId: 'thread-1',
    question: 'Agent "Genie" requests a change to "Genie": need delegation',
    context: {
      source: 'agent_change',
      change: {
        changeId: 'change-1',
        diff: {},
        capabilityDelta: {
          added: ['agents_spawn'],
          removed: [],
          directAdded: [],
          permissionsEscalated: [],
          skillsAdded: [],
          budgetExpanded: [],
          sourcesAdded: [],
          sourceLevelsUpgraded: [],
          secretsAdded: [],
          pluginsEnabled: [],
          mcpServersAdded: [],
          modeChanged: false,
        },
        reason: 'need delegation',
        requestedBy: { agentId: 'agent-requester', name: 'Genie' },
        expiresAt: new Date(0).toISOString(),
      },
    },
  };
  const executor = new StubLocalExecutor();
  const handler = new StubAgentChangeApply();
  const registry = new ApprovalApplyRegistry();
  registry.register(handler);
  const useCase = new DecideApprovalUseCase(
    store,
    new MemoryApprovalEvents(),
    new StubApprovalAuthority(),
    new MemoryPermissionRules(),
    executor,
    new StubEventClaims(),
    new StubNodeCommands(),
    new StubFleetHub(),
    new AgentsStub(),
    new ModesStub(),
    new StubFileRules(),
    new StubMachineConfig(),
    new StubSourceLocation(),
    silentLogger(),
    undefined,
    registry,
  );
  return { useCase, store, executor, handler };
}

describe('DecideApprovalUseCase agent_change wake', () => {
  test('approve applies the change and wakes the requesting thread with the outcome', async () => {
    const { useCase, executor, handler } = buildAgentChange();
    const result = await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: { decision: 'approve', surface: 'web' },
    });
    expect(result.winner).toBe(true);
    expect(handler.approved).toEqual(['approval-1']);
    expect(executor.enqueued).toHaveLength(1);
    expect(executor.enqueued[0]).toMatchObject({
      threadId: 'thread-1',
      targetAgentIds: ['agent-requester'],
      origin: 'approval',
      clientEventId: 'approval-decision:approval-1',
    });
    expect(executor.enqueued[0]?.text).toContain('Approved your capability change change-1');
    expect(executor.enqueued[0]?.text).toContain('takes effect from the next run');
  });

  test('deny applies the denial and wakes the thread with the denial outcome', async () => {
    const { useCase, executor, handler } = buildAgentChange();
    await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: { decision: 'deny', surface: 'web' },
    });
    expect(handler.denied).toEqual(['approval-1']);
    expect(executor.enqueued[0]?.text).toContain('Denied your capability change change-1');
    expect(executor.enqueued[0]?.text).toContain('Nothing was applied');
  });

  test('a threadless approval applies without a wake', async () => {
    const { useCase, store, executor } = buildAgentChange();
    if (store.row !== null) {
      store.row = { ...store.row, threadId: null };
    }
    await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: { decision: 'approve', surface: 'web' },
    });
    expect(executor.enqueued).toHaveLength(0);
  });
});
