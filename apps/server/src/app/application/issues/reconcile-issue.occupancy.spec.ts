import { describe, expect, test } from 'bun:test';
import { Logger } from '@harnesys/brix';
import type { RuleGuard } from '@harnesys/contracts';
import { BOARD_TEMPLATES } from '@harnesys/contracts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type { BoardRuleRecord, IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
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

const ORG = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';
const LABEL_ID = '11111111-1111-1111-1111-111111111111';
const RULE_ID = '22222222-2222-2222-2222-222222222222';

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

function assignRule(
  guards: RuleGuard[],
  actorId = 'actor-agent-1',
): BoardRuleRecord {
  return {
    id: RULE_ID,
    trigger: { type: 'status_entered', statusKey: 'todo' },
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

function assignedIssue(parts: Partial<ReturnType<typeof issueRecord>> = {}) {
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

function executionRow(parts: Partial<IssueExecution> & { id: string }): IssueExecution {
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

function fixture(parts: {
  issue: ReturnType<typeof assignedIssue>;
  rules?: BoardRuleRecord[];
  maxRunsPerStatus?: number;
  journalRows?: IssueExecution[];
  executionRows?: IssueExecution[];
  agentIds?: string[];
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
    stubAssignments(issues),
    ruleDirectoryFor(parts.agentIds ?? ['agent-1', 'agent-2']),
    stubCreateIssueWorktree(),
    new SilentLogger(),
    new MemoryIssueExecutionJournal(parts.journalRows ?? []),
  );
  return { issues, fire, events, executions, useCase };
}

describe('reconcile occupancy', () => {
  test('a failed run settles the occupancy: no auto-retry, state cleared', async () => {
    const parts = fixture({
      issue: assignedIssue({ statusEnteredAt: NOW }),
      journalRows: [
        executionRow({ id: 'exec-1', outcome: 'failed', settledAt: NOW, stopReason: 'exit 1' }),
      ],
    });
    await parts.useCase.execute({ orgId: ORG, issueId: 'issue-1' });
    expect(parts.fire.requests).toHaveLength(0);
    const stored = parts.issues.rows.get('issue-1');
    expect(stored?.blockedReason).toBeNull();
    expect(stored?.retryAt).toBeNull();
  });

  test('a settled occupancy dispatches again only for a new desired agent', async () => {
    const parts = fixture({
      issue: assignedIssue({
        statusEnteredAt: NOW,
        assigneeAgentId: 'agent-2',
        assigneeActorId: 'actor-agent-2',
        assignee: {
          id: 'actor-agent-2',
          kind: 'agent',
          displayName: 'agent-2',
          handle: null,
          avatar: null,
          color: null,
          status: 'active',
        },
      }),
      journalRows: [executionRow({ id: 'exec-1', outcome: 'completed', settledAt: NOW })],
      rules: [assignRule([], 'actor-agent-2')],
    });
    await parts.useCase.execute({ orgId: ORG, issueId: 'issue-1' });
    expect(parts.fire.requests).toHaveLength(1);
  });

  test('a card guard-blocked before its first run dispatches once the guard passes', async () => {
    const parts = fixture({
      issue: assignedIssue({ statusEnteredAt: NOW }),
      rules: [assignRule([{ check: { type: 'has_label', labelId: LABEL_ID }, onFail: 'block' }])],
    });
    await parts.useCase.execute({ orgId: ORG, issueId: 'issue-1' });
    expect(parts.fire.requests).toHaveLength(0);
    expect(parts.issues.rows.get('issue-1')?.blockedReason).toBe('a required label is missing');
    expect(parts.issues.rows.get('issue-1')?.fireTrail.at(-1)?.reasonCode).toBe('blocked-by-guard');

    await parts.issues.update(ORG, 'issue-1', { labels: [LABEL_ID] });
    await parts.useCase.execute({ orgId: ORG, issueId: 'issue-1' });
    expect(parts.fire.requests).toHaveLength(1);
    expect(parts.issues.rows.get('issue-1')?.blockedReason).toBeNull();
  });

  test('the run cap blocks the reconciler dispatch and records the reason', async () => {
    const parts = fixture({
      issue: assignedIssue({ statusEnteredAt: NOW }),
      maxRunsPerStatus: 2,
      rules: [assignRule([])],
      journalRows: [
        executionRow({
          id: 'exec-1',
          outcome: 'cancelled',
          settledAt: '1969-12-31T23:00:00.000Z',
          runId: 'run-old-1',
        }),
        executionRow({
          id: 'exec-2',
          outcome: 'completed',
          settledAt: '1969-12-31T23:30:00.000Z',
          runId: 'run-old-2',
        }),
      ],
    });
    await parts.useCase.execute({ orgId: ORG, issueId: 'issue-1' });
    expect(parts.fire.requests).toHaveLength(0);
    const stored = parts.issues.rows.get('issue-1');
    expect(stored?.blockedReason).toBe('run cap reached: 2 runs in todo');
    expect(stored?.fireTrail.at(-1)?.outcome).toBe('suppressed');
  });

  test('a legacy card without a status anchor keeps the correlation logic', async () => {
    const parts = fixture({
      issue: assignedIssue({
        statusEnteredAt: null,
        fireTrail: [
          { agentId: 'agent-1', statusKey: 'todo', reason: 'rule', outcome: 'fired', at: NOW },
        ],
      }),
      executionRows: [executionRow({ id: 'exec-1', state: 'released' })],
    });
    await parts.useCase.execute({ orgId: ORG, issueId: 'issue-1' });
    expect(parts.fire.requests).toHaveLength(0);
    expect(parts.issues.rows.get('issue-1')?.blockedReason).toBeNull();
  });
});
