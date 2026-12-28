import { Logger } from '@harnesys/brix';
import type { RuleGuard } from '@harnesys/contracts';
import { BOARD_TEMPLATES } from '@harnesys/contracts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type { BoardRuleRecord, IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import { ImmediateTransactions } from './assignment.service.fixture.ts';
import type { AssignmentService } from './assignment.service.ts';
import { stubAssignments } from './assignment.test-fakes.ts';
import {
  MemoryBoards,
  MemoryIssues,
  MemoryLabels,
  MemorySources,
  StubProfiles,
} from './create-issue.use-case.fakes.ts';
import {
  createDriver,
  createMaterializations,
  createWorktrees,
  issueRecord,
  MemoryIssueExecutions,
  RecordingEvents,
  StubIssueFire,
  StubMachineConfig,
  stubCreateIssueWorktree,
} from './dispatch-issue-execution.fakes.ts';
import { MemoryIssueExecutionJournal } from './dispatch-issue-journal.fakes.ts';
import { ReconcileIssueUseCase } from './reconcile-issue.use-case.ts';

export const ORG = 'org-1';
export const NOW = '2026-01-01T00:00:00.000Z';
export const LABEL_ID = '11111111-1111-1111-1111-111111111111';
export const RULE_ID = '22222222-2222-2222-2222-222222222222';

class SilentLogger extends Logger {
  child(): Logger {
    return this;
  }
  info(): void {}
  debug(): void {}
  warn(): void {}
  error(): void {}
}

class MemoryMultiAgents extends AgentRegistryPort {
  constructor(private readonly rows: AgentRecord[]) {
    super();
  }

  async list(): Promise<AgentRecord[]> {
    return this.rows;
  }

  async findById(_orgId: string, id: string): Promise<AgentRecord | undefined> {
    return this.rows.find((row) => row.id === id);
  }
  findByName(): Promise<undefined> {
    return Promise.resolve(undefined);
  }

  insert(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }

  update(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }

  delete(): Promise<void> {
    return Promise.resolve();
  }
}

function agent(id: string): AgentRecord {
  return {
    id,
    orgId: ORG,
    name: id,
    role: 'dev',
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
    config: {},
    hooks: [],
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function actorRecord(actorId: string, kind: 'agent' | 'user'): Record<string, unknown> {
  return {
    id: actorId,
    orgId: ORG,
    kind,
    refId: actorId.startsWith('actor-') ? actorId.slice('actor-'.length) : actorId,
    displayName: actorId,
    handle: null,
    avatar: null,
    color: null,
    status: 'active',
  };
}

function ruleDirectoryFor(agentIds: string[]) {
  return {
    snapshot: async () => ({
      actors: [
        ...agentIds.map((id) => actorRecord(`actor-${id}`, 'agent')),
        actorRecord('actor-user-1', 'user'),
      ],
      agents: agentIds.map((id) => ({ id, status: 'active' })),
      departments: [],
      memberships: [],
      orgRoleActorIds: { owner: [], admin: [] },
    }),
  } as never;
}

function board(rules: BoardRuleRecord[] = [], maxRunsPerStatus?: number): IssueBoardRecord {
  return {
    id: 'board-1',
    orgId: ORG,
    name: 'Board',
    description: '',
    color: '#000000',
    icon: 'box',
    status: 'active',
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    statuses: BOARD_TEMPLATES.dev.statuses.map((status) => ({ ...status })),
    rules,
    ...(maxRunsPerStatus === undefined ? {} : { maxRunsPerStatus }),
  } as IssueBoardRecord;
}

export const WORKFLOW_ID = '99999999-9999-4999-8999-999999999999';

export function workflowGateRule(statusKey = 'in_progress'): BoardRuleRecord {
  return {
    id: '33333333-3333-4333-8333-333333333333',
    trigger: { type: 'status_entered', statusKey },
    conditions: [],
    guards: [],
    actions: [
      {
        type: 'run_workflow',
        step: 'audit',
        workflowId: WORKFLOW_ID,
        verdicts: ['pass', 'reject'],
        phase: 'gate',
        comment: 'always',
      },
    ],
    position: 0,
    enabled: true,
    createdByUserId: null,
    createdByActorId: null,
    createdAt: NOW,
  };
}

export function assignRule(
  guards: RuleGuard[],
  actorId = 'actor-agent-1',
  statusKey = 'todo',
): BoardRuleRecord {
  return {
    id: RULE_ID,
    trigger: { type: 'status_entered', statusKey },
    conditions: [],
    guards,
    actions: [{ type: 'assign', target: { kind: 'actor', actorId } }],
    position: 0,
    enabled: true,
    createdByUserId: null,
    createdByActorId: null,
    createdAt: NOW,
  };
}

export function assignedIssue(parts: Partial<ReturnType<typeof issueRecord>> = {}) {
  return issueRecord({
    statusKey: 'todo',
    sourceId: null,
    branch: null,
    assigneeAgentId: 'agent-1',
    assigneeActorId: 'actor-agent-1',
    assignee: {
      id: 'actor-agent-1',
      kind: 'agent',
      displayName: 'agent-1',
      handle: null,
      avatar: null,
      color: null,
      status: 'active',
    },
    ...parts,
  });
}

export function executionRow(parts: Partial<IssueExecution> & { id: string }): IssueExecution {
  return {
    orgId: ORG,
    issueId: 'issue-1',
    runId: 'run-1',
    agentId: 'agent-1',
    worktreeId: null,
    correlationId: 'issue:issue-1:todo:agent-1',
    leaseEpoch: 1,
    state: 'released',
    requestedStatus: 'todo',
    ruleId: null,
    profileId: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...parts,
  };
}

function rejectingAssignments(issues: MemoryIssues): AssignmentService {
  const stub = stubAssignments(issues);
  stub.assign = async () => {
    throw new Error('assignment rejected');
  };
  return stub;
}

export function fixture(parts: {
  issue: ReturnType<typeof assignedIssue>;
  rules?: BoardRuleRecord[];
  maxRunsPerStatus?: number;
  journalRows?: IssueExecution[];
  executionRows?: IssueExecution[];
  agentIds?: string[];
  failingAssignment?: boolean;
  scripts?: unknown;
  workflows?: unknown;
}): {
  issues: MemoryIssues;
  fire: StubIssueFire;
  events: RecordingEvents;
  executions: MemoryIssueExecutions;
  useCase: ReconcileIssueUseCase;
} {
  const issues = new MemoryIssues();
  issues.rows.set('issue-1', parts.issue);
  const fire = new StubIssueFire();
  const events = new RecordingEvents();
  const executions = new MemoryIssueExecutions();
  for (const row of parts.executionRows ?? []) {
    executions.rows.set(row.id, row);
  }
  const agents = new MemoryMultiAgents((parts.agentIds ?? ['agent-1', 'agent-2']).map(agent));
  const useCase = new ReconcileIssueUseCase(
    issues,
    new MemoryBoards(board(parts.rules ?? [], parts.maxRunsPerStatus)),
    agents,
    new MemoryLabels([
      { id: LABEL_ID, orgId: ORG, title: 'go', color: '#fff', createdAt: NOW, updatedAt: NOW },
    ]),
    { listAll: async () => [] } as never,
    new StubProfiles(),
    executions,
    fire,
    events,
    createWorktrees(null),
    new StubMachineConfig(),
    createDriver(null),
    {} as never,
    new MemorySources(null),
    createMaterializations(),
    parts.failingAssignment === true ? rejectingAssignments(issues) : stubAssignments(issues),
    ruleDirectoryFor(parts.agentIds ?? ['agent-1', 'agent-2']),
    stubCreateIssueWorktree(),
    new ImmediateTransactions(),
    new SilentLogger(),
    new MemoryIssueExecutionJournal(parts.journalRows ?? []),
    parts.scripts as never,
    parts.workflows as never,
  );
  return { issues, fire, events, executions, useCase };
}
