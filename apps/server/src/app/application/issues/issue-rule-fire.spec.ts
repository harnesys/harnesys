import { describe, expect, test } from 'bun:test';
import { Logger } from '@harnesys/brix';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { type IssueDomainEvent, IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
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
  createLayout,
  createMaterializations,
  createWorktrees,
  MemoryIssueExecutions,
  StubIssueFire,
  StubMachineConfig,
  StubWake,
} from './create-issue.use-case.work-fakes.ts';
import { fireIssueRules, type IssueRuleFireDeps } from './issue-rule-fire.ts';
import { RuleNotifier } from './rule-notifier.ts';

const ORG = 'org-1';
const NOW = '2026-12-03T00:00:00.000Z';

function board(): IssueBoardRecord {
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

function issue(): IssueRecord {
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

class FailingIssues extends MemoryIssues {
  override async update(): Promise<IssueRecord> {
    throw new Error('persist failed');
  }
}

class RecordingEvents extends IssueEventsPort {
  readonly events: IssueDomainEvent[] = [];

  subscribe(): () => void {
    return () => {};
  }

  emit(_orgId: string, event: IssueDomainEvent): void {
    this.events.push(event);
  }
}

class SpyRuleNotifier extends RuleNotifier {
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

class SilentLogger extends Logger {
  child(): Logger {
    return this;
  }

  info(): void {}

  debug(): void {}

  warn(): void {}

  error(): void {}
}

function deps(
  issues: MemoryIssues,
  events: RecordingEvents,
  notifier: SpyRuleNotifier,
): IssueRuleFireDeps {
  return {
    issues,
    boards: new MemoryBoards(board()),
    dependencies: new MemoryDependencies(),
    agents: new MemoryAgents({
      id: 'agent-1',
      orgId: ORG,
      name: 'Coder',
      role: 'coder',
      instructions: '',
      modelId: 'model-a',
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
    }),
    labels: new MemoryLabels(),
    executions: new MemoryIssueExecutions(),
    fire: new StubIssueFire(),
    events,
    sources: new MemorySources(null),
    profiles: new StubProfiles(),
    worktrees: createWorktrees(),
    machineConfig: new StubMachineConfig(),
    layout: createLayout(),
    driver: createDriver(),
    materializations: createMaterializations(),
    wake: new StubWake(),
    assignments: stubAssignments(issues),
    ruleDirectory: stubRuleDirectory(),
    ruleNotifier: notifier,
    log: new SilentLogger(),
  };
}

describe('fireIssueRules notifications', () => {
  test('a failed rule outcome persist produces no notification', async () => {
    const issues = new FailingIssues();
    await issues.insert(issue());
    const events = new RecordingEvents();
    const notifier = new SpyRuleNotifier(issues);
    await expect(
      fireIssueRules(deps(issues, events, notifier), {
        orgId: ORG,
        issue: issue(),
        board: board(),
        explicitAssignment: null,
        byActorId: null,
      }),
    ).rejects.toThrow('persist failed');
    expect(notifier.calls).toBe(0);
    expect(events.events.some((event) => event.type === 'rule-notification')).toBe(false);
  });

  test('notifies only after the rule outcome is persisted', async () => {
    const issues = new MemoryIssues();
    await issues.insert(issue());
    const events = new RecordingEvents();
    const notifier = new SpyRuleNotifier(issues);
    const result = await fireIssueRules(deps(issues, events, notifier), {
      orgId: ORG,
      issue: issue(),
      board: board(),
      explicitAssignment: null,
      byActorId: null,
    });
    expect(result.issue.statusKey).toBe('done');
    expect(notifier.calls).toBe(1);
    expect(notifier.persistedStatus).toBe('done');
    expect(events.events.some((event) => event.type === 'rule-notification')).toBe(true);
  });
});
