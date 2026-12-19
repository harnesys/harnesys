import { describe, expect, test } from 'bun:test';
import type { FleetContentProxyPort } from '../../domain/fleet/fleet-content-proxy.port.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import {
  stubActingActors,
  stubAssignments,
  stubPublics,
  stubRuleDirectory,
} from './assignment.test-fakes.ts';
import {
  MemoryAgents,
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
  MemoryIssueExecutions,
  StubCreateIssueWorktree,
  StubIssueFire,
  StubMachineConfig,
} from './create-issue.use-case.work-fakes.ts';
import {
  issueRecord,
  NOW,
  RecordingEvents,
  SilentLogger,
} from './dispatch-issue-execution.fakes.ts';
import { MemoryIssueExecutionJournal } from './dispatch-issue-journal.fakes.ts';
import { NudgeIssueUseCase } from './nudge-issue.use-case.ts';

const ORG = 'org-1';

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
    maxRunsPerStatus: 2,
    statuses: [{ key: 'todo', label: 'Todo', category: 'started', order: 0, isEntry: true }],
    rules: [],
  };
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
    outcome: 'completed',
    stopReason: null,
    settledAt: NOW,
    createdAt: NOW,
    updatedAt: NOW,
    ...parts,
  };
}

function cappedJournal(): MemoryIssueExecutionJournal {
  return new MemoryIssueExecutionJournal([
    executionRow({ id: 'exec-1' }),
    executionRow({ id: 'exec-2', runId: 'run-2', outcome: 'failed' }),
  ]);
}

interface Harness {
  useCase: NudgeIssueUseCase;
  issues: MemoryIssues;
  fire: StubIssueFire;
}

function harness(parts: {
  journal: MemoryIssueExecutionJournal;
  issue?: Partial<IssueRecord>;
  scripts?: unknown;
}): Harness {
  const issues = new MemoryIssues();
  issues.rows.set(
    'issue-1',
    issueRecord({
      statusKey: 'todo',
      sourceId: null,
      branch: null,
      assigneeAgentId: 'agent-1',
      assigneeActorId: 'actor-agent-1',
      ...parts.issue,
    }),
  );
  const fire = new StubIssueFire();
  const contentProxy: FleetContentProxyPort = {
    requestProxy: () => Promise.reject(new Error('not used')),
  };
  const useCase = new NudgeIssueUseCase(
    issues,
    new MemoryBoards(board()),
    new MemoryAgents({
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
    new MemoryLabels(),
    new StubProfiles(),
    new MemoryIssueExecutions(),
    parts.journal,
    fire,
    createWorktrees(),
    new StubMachineConfig(),
    createDriver(),
    contentProxy,
    new MemorySources(null),
    createMaterializations(),
    new RecordingEvents(),
    stubAssignments(issues),
    stubActingActors(),
    stubPublics(),
    stubRuleDirectory(),
    new StubCreateIssueWorktree(),
    new SilentLogger(),
    parts.scripts as never,
  );
  return { useCase, issues, fire };
}

describe('NudgeIssueUseCase run cap', () => {
  test('a nudge at the run cap is suppressed with the standard fireTrail entry', async () => {
    const h = harness({ journal: cappedJournal() });
    const result = await h.useCase.execute({ orgId: ORG, issueId: 'issue-1' });
    expect(result.outcome).toBe('failed');
    expect(result.message).toBe('run cap reached: 2 runs in todo');
    expect(h.fire.requests).toHaveLength(0);
    const stored = h.issues.rows.get('issue-1');
    expect(stored?.blockedReason).toBe('run cap reached: 2 runs in todo');
    expect(stored?.fireTrail.at(-1)).toMatchObject({
      outcome: 'suppressed',
      reasonCode: 'cap-reached',
      error: 'run cap reached: 2 runs in todo',
    });
  });

  test('a nudge below the cap fires through the automatic path', async () => {
    const h = harness({
      journal: new MemoryIssueExecutionJournal([executionRow({ id: 'exec-1' })]),
    });
    const result = await h.useCase.execute({ orgId: ORG, issueId: 'issue-1' });
    expect(result.outcome).toBe('fired');
    expect(h.fire.requests).toHaveLength(1);
  });

  test('a stale cap blockedReason is cleared when the nudge starts a new run', async () => {
    const capText = 'run cap reached: 2 runs in todo';
    const h = harness({
      journal: new MemoryIssueExecutionJournal([]),
      issue: {
        blockedReason: capText,
        fireTrail: [
          {
            agentId: 'agent-1',
            statusKey: 'todo',
            reason: 'rule',
            outcome: 'suppressed',
            reasonCode: 'cap-reached',
            error: capText,
            at: NOW,
          },
        ],
      },
    });
    const result = await h.useCase.execute({ orgId: ORG, issueId: 'issue-1' });
    expect(result.outcome).toBe('fired');
    expect(h.fire.requests).toHaveLength(1);
    expect(h.issues.rows.get('issue-1')?.blockedReason).toBeNull();
  });

  test('a running script gate blocks the nudge and keeps blockedReason', async () => {
    const reason = 'script gate validate is still running in todo; wait for it to settle';
    const h = harness({
      journal: new MemoryIssueExecutionJournal([]),
      scripts: {
        gateBlockReason: async (
          _orgId: string,
          _issue: IssueRecord,
          options?: { allowSettledFailure?: boolean },
        ) => (options?.allowSettledFailure === true ? reason : reason),
      },
    });
    const result = await h.useCase.execute({ orgId: ORG, issueId: 'issue-1' });
    expect(result.outcome).toBe('failed');
    expect(result.message).toBe(reason);
    expect(h.fire.requests).toHaveLength(0);
    expect(h.issues.rows.get('issue-1')?.blockedReason).toBe(reason);
  });

  test('a settled failed script gate can be bypassed by an explicit nudge', async () => {
    const failed =
      'script gate validate failed has no matching script_settled branch; fix the rule or move the card';
    let seenOptions: { allowSettledFailure?: boolean } | undefined;
    const h = harness({
      journal: new MemoryIssueExecutionJournal([]),
      issue: { blockedReason: failed },
      scripts: {
        gateBlockReason: async (
          _orgId: string,
          _issue: IssueRecord,
          options?: { allowSettledFailure?: boolean },
        ) => {
          seenOptions = options;
          return options?.allowSettledFailure === true ? null : failed;
        },
      },
    });
    const result = await h.useCase.execute({ orgId: ORG, issueId: 'issue-1' });
    expect(seenOptions).toEqual({ allowSettledFailure: true });
    expect(result.outcome).toBe('fired');
    expect(h.fire.requests).toHaveLength(1);
    expect(h.issues.rows.get('issue-1')?.blockedReason).toBeNull();
  });

  test('a guard blockedReason still stops the nudge before dispatch', async () => {
    const h = harness({
      journal: new MemoryIssueExecutionJournal([]),
      issue: { blockedReason: 'a source repository is required' },
    });
    const result = await h.useCase.execute({ orgId: ORG, issueId: 'issue-1' });
    expect(result.outcome).toBe('failed');
    expect(result.message).toContain('blocked by a rule guard');
    expect(h.fire.requests).toHaveLength(0);
    expect(h.issues.rows.get('issue-1')?.fireTrail).toEqual([]);
  });
});
