import { Logger } from '@harnesys/brix';
import type { RuleAction, RuleTrigger } from '@harnesys/contracts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type { BoardRuleRecord, IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueLabelRecord } from '../../domain/issue/label.ts';
import {
  stubActorDirectory,
  stubAssignments,
  stubRuleDirectory,
  stubRuleNotifier,
} from './assignment.test-fakes.ts';
import {
  MemoryAgents,
  MemoryBoards,
  MemoryDependencies,
  MemoryIssues,
  MemoryLabels,
  MemorySources,
  StubProfiles,
} from './create-issue.use-case.fakes.ts';
import {
  createDriver,
  createLayout,
  createMaterializations,
  createWorktrees,
  MemoryIssueExecutions,
  StubCreateIssueWorktree,
  StubIssueFire,
  StubMachineConfig,
  StubWake,
} from './create-issue.use-case.work-fakes.ts';
import { IssueAssignmentDispatchService } from './dispatch-assigned-agent.ts';
import { issueRecord, RecordingEvents } from './dispatch-issue-execution.fakes.ts';
import { MemoryIssueExecutionJournal } from './dispatch-issue-journal.fakes.ts';
import { RunSettledRulesUseCase } from './run-settled-rules.use-case.ts';

export const ORG = 'org-1';
export const NOW = '2026-12-03T00:00:00.000Z';

function agent(): AgentRecord {
  return {
    id: 'agent-1',
    orgId: ORG,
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
    defaultRunDirectory: null,
    config: {},
    hooks: [],
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function board(rules: BoardRuleRecord[], maxRunsPerStatus?: number): IssueBoardRecord {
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
    ...(maxRunsPerStatus === undefined ? {} : { maxRunsPerStatus }),
    statuses: [
      { key: 'todo', label: 'Todo', category: 'backlog', order: 0, isEntry: true },
      { key: 'doing', label: 'Doing', category: 'started', order: 1, isEntry: false },
      { key: 'done', label: 'Done', category: 'finished', order: 2, isEntry: false },
    ],
    rules,
  };
}

export function rulesFor(outcomes: RuleTrigger, actions: RuleAction[]): BoardRuleRecord[] {
  return [
    {
      id: 'rule-1',
      trigger: outcomes,
      conditions: [],
      guards: [],
      actions,
      position: 0,
      enabled: true,
      createdByUserId: null,
      createdByActorId: null,
      createdAt: NOW,
    },
  ];
}

class SilentLogger extends Logger {
  child(): Logger {
    return this;
  }

  info(): void {}

  debug(): void {}

  warn(): void {}

  error(): void {}
}

export interface Harness {
  useCase: RunSettledRulesUseCase;
  issues: MemoryIssues;
  fire: StubIssueFire;
  executions: MemoryIssueExecutions;
  events: RecordingEvents;
}

export function harness(
  rules: BoardRuleRecord[],
  journal: MemoryIssueExecutionJournal = new MemoryIssueExecutionJournal([]),
  maxRunsPerStatus?: number,
): Harness {
  const issues = new MemoryIssues();
  const fire = new StubIssueFire();
  const executions = new MemoryIssueExecutions();
  const events = new RecordingEvents();
  const boards = new MemoryBoards(board(rules, maxRunsPerStatus));
  const agents = new MemoryAgents(agent());
  const profiles = new StubProfiles();
  const labels = new MemoryLabels([labelRecord()]);
  const sources = new MemorySources(null);
  const materializations = createMaterializations();
  const worktrees = createWorktrees();
  const machineConfig = new StubMachineConfig();
  const layout = createLayout();
  const driver = createDriver();
  const createIssueWorktree = new StubCreateIssueWorktree();
  const dispatch = new IssueAssignmentDispatchService(
    issues,
    boards,
    agents,
    profiles,
    executions,
    fire,
    events,
    sources,
    materializations,
    worktrees,
    machineConfig,
    layout,
    driver,
    createIssueWorktree,
    new SilentLogger(),
    journal,
  );
  const useCase = new RunSettledRulesUseCase(
    issues,
    boards,
    new MemoryDependencies(),
    labels,
    events,
    new StubWake(),
    stubAssignments(issues),
    stubRuleDirectory(),
    stubRuleNotifier(),
    executions,
    journal,
    { stopActiveRun: async () => true } as never,
    stubActorDirectory(),
    dispatch,
    agents,
    profiles,
    fire,
    sources,
    materializations,
    worktrees,
    machineConfig,
    layout,
    driver,
    createIssueWorktree,
    new SilentLogger(),
  );
  return { useCase, issues, fire, executions, events };
}

function labelRecord(): IssueLabelRecord {
  return {
    id: 'label-frontend',
    orgId: ORG,
    title: 'frontend',
    color: '#00ff00',
    createdAt: NOW,
    updatedAt: NOW,
  };
}

export function settledEvent(
  outcome: 'completed' | 'failed' | 'cancelled' = 'completed',
  options: { fromCancellation?: boolean } = {},
) {
  return {
    type: 'issue-execution-settled' as const,
    issueId: 'issue-1',
    runId: 'run-1',
    agentId: 'agent-1',
    outcome,
    startedAt: NOW,
    settledAt: NOW,
    ...(options.fromCancellation === true ? { fromCancellation: true } : {}),
  };
}

export async function insertIssue(
  issues: MemoryIssues,
  parts: Partial<IssueRecord>,
): Promise<void> {
  issues.rows.set(
    'issue-1',
    issueRecord({ boardId: 'board-1', statusKey: 'doing', sourceId: null, branch: null, ...parts }),
  );
}
