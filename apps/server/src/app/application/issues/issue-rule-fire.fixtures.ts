import { Logger } from '@harnesys/brix';
import type { RuleAction, RuleCondition } from '@harnesys/contracts';
import type { BoardRuleRecord, IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { type IssueDomainEvent, IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import { ImmediateTransactions } from './assignment.service.fixture.ts';
import { stubAssignments, stubRuleDirectory } from './assignment.test-fakes.ts';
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
  createMaterializations,
  createWorktrees,
  MemoryIssueExecutions,
  StubCreateIssueWorktree,
  StubIssueFire,
  StubMachineConfig,
  StubWake,
} from './create-issue.use-case.work-fakes.ts';
import { MemoryIssueExecutionJournal } from './dispatch-issue-journal.fakes.ts';
import type { IssueRuleFireDeps } from './issue-rule-fire.ts';
import { RuleNotifier } from './rule-notifier.ts';

export const ORG = 'org-1';
export const NOW = '2026-12-03T00:00:00.000Z';

export function board(): IssueBoardRecord {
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
    statuses: [
      { key: 'doing', label: 'Doing', category: 'started', order: 0, isEntry: true },
      { key: 'done', label: 'Done', category: 'finished', order: 1, isEntry: false },
    ],
    rules: [
      {
        id: 'rule-1',
        trigger: { type: 'status_entered', statusKey: 'doing' },
        conditions: [],
        guards: [],
        actions: [
          {
            type: 'notify',
            targets: [{ targetKind: 'org-role', role: 'owner' }],
            text: 'moved to done',
          },
          { type: 'set_status', statusKey: 'done' },
        ],
        position: 0,
        enabled: true,
        createdByUserId: null,
        createdByActorId: null,
        createdAt: NOW,
      },
    ],
  };
}

export function issue(): IssueRecord {
  return {
    id: 'issue-1',
    orgId: ORG,
    boardId: 'board-1',
    title: 'Fix',
    description: '',
    statusKey: 'doing',
    priority: 2,
    type: 'task',
    assigneeAgentId: null,
    assigneeActorId: null,
    assignee: null,
    assignedByActorId: null,
    assignedBy: null,
    assignedAt: null,
    createdByActorId: null,
    createdBy: null,
    labels: [],
    parentIssueId: null,
    startDate: null,
    dueDate: null,
    closedAt: null,
    fireTrail: [],
    blockedReason: null,
    retryAt: null,
    sourceId: null,
    workspaceSubpath: null,
    branch: null,
    worktreeOnStatus: null,
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

export function ruleRecord(
  id: string,
  actions: RuleAction[],
  conditions: RuleCondition[] = [],
): BoardRuleRecord {
  return {
    id,
    trigger: { type: 'status_entered', statusKey: 'doing' },
    conditions,
    guards: [],
    actions,
    position: 0,
    enabled: true,
    createdByUserId: null,
    createdByActorId: null,
    createdAt: NOW,
  };
}

export function executionRow(parts: Partial<IssueExecution> & { id: string }): IssueExecution {
  return {
    orgId: ORG,
    issueId: 'issue-1',
    runId: 'run-1',
    agentId: 'agent-1',
    worktreeId: null,
    correlationId: 'issue:issue-1:doing:agent-1',
    leaseEpoch: 1,
    state: 'released',
    requestedStatus: 'doing',
    ruleId: null,
    profileId: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...parts,
  };
}

export class RecordingEvents extends IssueEventsPort {
  readonly events: IssueDomainEvent[] = [];

  subscribe(): () => void {
    return () => {};
  }

  emit(_orgId: string, event: IssueDomainEvent): void {
    this.events.push(event);
  }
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

export class SpyRuleNotifier extends RuleNotifier {
  calls = 0;
  persistedStatus: string | null = null;

  constructor(private readonly issues: MemoryIssues) {
    super(null as never, new SilentLogger());
  }

  override async deliver(_orgId: string, issue: IssueRecord): Promise<void> {
    this.calls += 1;
    this.persistedStatus = this.issues.rows.get(issue.id)?.statusKey ?? null;
  }
}

export function deps(
  issues: MemoryIssues,
  events: RecordingEvents,
  notifier: SpyRuleNotifier,
  options: {
    journal?: MemoryIssueExecutionJournal;
    rules?: BoardRuleRecord[];
    maxRunsPerStatus?: number;
    fire?: StubIssueFire;
  } = {},
): IssueRuleFireDeps {
  return {
    issues,
    boards: new MemoryBoards({
      ...board(),
      ...(options.maxRunsPerStatus === undefined
        ? {}
        : { maxRunsPerStatus: options.maxRunsPerStatus }),
      ...(options.rules === undefined ? {} : { rules: options.rules }),
    }),
    dependencies: new MemoryDependencies(),
    agents: new MemoryAgents({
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
      config: {},
      hooks: [],
      createdAt: NOW,
      updatedAt: NOW,
    }),
    labels: new MemoryLabels(),
    executions: new MemoryIssueExecutions(),
    ...(options.journal === undefined ? {} : { journal: options.journal }),
    fire: options.fire ?? new StubIssueFire(),
    events,
    sources: new MemorySources(null),
    profiles: new StubProfiles(),
    worktrees: createWorktrees(),
    machineConfig: new StubMachineConfig(),
    driver: createDriver(),
    materializations: createMaterializations(),
    wake: new StubWake(),
    assignments: stubAssignments(issues),
    transactions: new ImmediateTransactions(),
    ruleDirectory: stubRuleDirectory(),
    ruleNotifier: notifier,
    createIssueWorktree: new StubCreateIssueWorktree(),
    log: new SilentLogger(),
  };
}
