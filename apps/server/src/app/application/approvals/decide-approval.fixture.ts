import type { AgentRecord } from '../../domain/agent/agent.ts';
import type { ApprovalDecideInput, ApprovalRecord } from '../../domain/approval/approval.ts';
import { ApprovalApplyPort } from '../../domain/approval/approval-apply.port.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import type { PermissionRuleRecord } from '../../domain/permissions/permission-rule-store.port.ts';
import { ApprovalApplyRegistry } from './approval-apply.registry.ts';
import { StubApprovalAuthority } from './approval-authority.fakes.ts';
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
import { DecideApprovalUseCase } from './decide-approval.use-case.ts';
import { StubFleetHub } from './fleet-hub-fakes.ts';
import { StubLocalExecutor } from './local-executor-fakes.ts';

export function approvalRow(): ApprovalRecord {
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
    archivedAt: null,
  };
}

export function agentRecord(): AgentRecord {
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
    config: {},
    hooks: [],
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
  };
}

export class StoreStub extends ApprovalStorePort {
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
        status:
          input.decision === 'deny' || input.decision === 'block_path' ? 'denied' : 'approved',
        decidedBy: input.surface,
        decidedAt: new Date(0).toISOString(),
      };
    }
    return { winner: true, status: this.row?.status === 'denied' ? 'denied' : 'approved' };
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

  async setArchived(): Promise<null> {
    return null;
  }
}

export function buildDecideApproval(): {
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

export function shellRowsOf(rules: MemoryPermissionRules): PermissionRuleRecord[] {
  return rules.rows.filter(
    (row) => row.kind === 'shell-cmd' && row.agentId === 'agent-1' && row.effect === 'allow',
  );
}
export class StubAgentChangeApply extends ApprovalApplyPort {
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

export function buildAgentChange(): {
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
        diff: { tools: { before: [], after: ['agents_spawn'] } },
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
