import { describe, expect, test } from 'bun:test';
import { BOARD_TEMPLATES } from '@harnesys/contracts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import {
  MemoryAgents,
  MemoryBoards,
  MemoryIssues,
  MemorySources,
  StubProfiles,
} from './create-issue.use-case.fakes.ts';
import { IssueAssignmentDispatchService } from './dispatch-assigned-agent.ts';
import {
  createDriver,
  createMaterializations,
  createWorktrees,
  issueRecord,
  MemoryIssueExecutions,
  RecordingEvents,
  SilentLogger,
  StubIssueFire,
  StubMachineConfig,
  stubCreateIssueWorktree,
} from './dispatch-issue-execution.fakes.ts';
import { MemoryIssueExecutionJournal } from './dispatch-issue-journal.fakes.ts';

const ORG = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';

function board(maxRunsPerStatus?: number): IssueBoardRecord {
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
    rules: [],
    ...(maxRunsPerStatus === undefined ? {} : { maxRunsPerStatus }),
  } as IssueBoardRecord;
}

function agent(): AgentRecord {
  return {
    id: 'agent-1',
    orgId: ORG,
    name: 'Coder',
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

function service(parts: {
  issues: MemoryIssues;
  fire: StubIssueFire;
  executions: MemoryIssueExecutions;
  journal?: MemoryIssueExecutionJournal;
  maxRunsPerStatus?: number;
}): IssueAssignmentDispatchService {
  return new IssueAssignmentDispatchService(
    parts.issues,
    new MemoryBoards(board(parts.maxRunsPerStatus)),
    new MemoryAgents(agent()),
    new StubProfiles(),
    parts.executions,
    parts.fire,
    new RecordingEvents(),
    new MemorySources(null),
    createMaterializations(),
    createWorktrees(null),
    new StubMachineConfig(),
    createDriver(null),
    stubCreateIssueWorktree(),
    new SilentLogger(),
    parts.journal,
  );
}

describe('IssueAssignmentDispatchService', () => {
  test('an agent assignment in a started column starts one run', async () => {
    const issues = new MemoryIssues();
    const fire = new StubIssueFire();
    const executions = new MemoryIssueExecutions();
    issues.rows.set(
      'issue-1',
      issueRecord({
        statusKey: 'todo',
        sourceId: null,
        branch: null,
        assigneeAgentId: 'agent-1',
        assigneeActorId: 'actor-agent-1',
        assignee: {
          id: 'actor-agent-1',
          kind: 'agent',
          displayName: 'Coder',
          handle: null,
          avatar: null,
          color: null,
          status: 'active',
        },
      }),
    );
    const result = await service({ issues, fire, executions }).dispatchIfStarted({
      orgId: ORG,
      issue: issueRecord({
        statusKey: 'todo',
        sourceId: null,
        branch: null,
        assigneeAgentId: 'agent-1',
        assigneeActorId: 'actor-agent-1',
      }),
    });
    expect(result.assigneeAgentId).toBe('agent-1');
    expect(fire.requests).toHaveLength(1);
    expect(executions.single()?.agentId).toBe('agent-1');
  });

  test('a blocked dispatch records a retry and a failed trail entry', async () => {
    const issues = new MemoryIssues();
    const fire = new StubIssueFire();
    const executions = new MemoryIssueExecutions();
    const assigned = issueRecord({
      sourceId: null,
      branch: 'main',
      assigneeAgentId: 'agent-1',
      assigneeActorId: 'actor-agent-1',
    });
    issues.rows.set('issue-1', assigned);
    const result = await service({ issues, fire, executions }).dispatchIfStarted({
      orgId: ORG,
      issue: assigned,
    });
    expect(fire.requests).toHaveLength(0);
    expect(executions.single()).toBeNull();
    expect(result.retryAt).not.toBeNull();
    expect(result.fireTrail.at(-1)).toMatchObject({
      agentId: 'agent-1',
      statusKey: 'todo',
      outcome: 'failed',
    });
  });

  test('a human assignment starts no run and creates no execution', async () => {
    const issues = new MemoryIssues();
    const fire = new StubIssueFire();
    const executions = new MemoryIssueExecutions();
    const human = issueRecord({
      statusKey: 'todo',
      assigneeAgentId: null,
      assigneeActorId: 'actor-user-1',
      assignee: {
        id: 'actor-user-1',
        kind: 'user',
        displayName: 'Ada',
        handle: null,
        avatar: null,
        color: null,
        status: 'active',
      },
    });
    issues.rows.set('issue-1', human);
    const result = await service({ issues, fire, executions }).dispatchIfStarted({
      orgId: ORG,
      issue: human,
    });
    expect(result.assigneeAgentId).toBeNull();
    expect(fire.requests).toHaveLength(0);
    expect(executions.single()).toBeNull();
  });

  test('the run cap suppresses an automatic dispatchIfStarted but not an explicit one', async () => {
    const journal = new MemoryIssueExecutionJournal([
      executionRow({ id: 'exec-1', outcome: 'completed', settledAt: NOW }),
      executionRow({ id: 'exec-2', outcome: 'failed', settledAt: NOW, runId: 'run-2' }),
    ]);
    const issues = new MemoryIssues();
    const assigned = issueRecord({
      statusKey: 'todo',
      sourceId: null,
      branch: null,
      assigneeAgentId: 'agent-1',
      assigneeActorId: 'actor-agent-1',
    });
    issues.rows.set('issue-1', assigned);

    const automaticFire = new StubIssueFire();
    await service({
      issues,
      fire: automaticFire,
      executions: new MemoryIssueExecutions(),
      journal,
      maxRunsPerStatus: 2,
    }).dispatchIfStarted({ orgId: ORG, issue: assigned });
    expect(automaticFire.requests).toHaveLength(0);
    expect(issues.rows.get('issue-1')?.blockedReason).toBe('run cap reached: 2 runs in todo');

    const explicitFire = new StubIssueFire();
    const explicitIssues = new MemoryIssues();
    explicitIssues.rows.set('issue-1', assigned);
    await service({
      issues: explicitIssues,
      fire: explicitFire,
      executions: new MemoryIssueExecutions(),
      journal,
      maxRunsPerStatus: 2,
    }).dispatchIfStarted({ orgId: ORG, issue: assigned, explicit: true });
    expect(explicitFire.requests).toHaveLength(1);
    expect(explicitIssues.rows.get('issue-1')?.blockedReason).toBeNull();
  });
});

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
