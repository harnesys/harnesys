import { describe, expect, test } from 'bun:test';
import type { CreateIssueBody } from '@harnesys/contracts';
import type { BoardRuleRecord } from '../../domain/issue/board.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import { MemoryBoards, MemoryIssues, MemoryLabels } from './create-issue.use-case.fakes.ts';
import {
  boardRecord,
  buildUseCase,
  createBody,
  labelRecord,
  NOW,
  ORG_ID,
  SOURCE_ID,
  sourceRecord,
} from './create-issue.use-case.spec-support.ts';
import { MemoryIssueExecutions, StubIssueFire } from './create-issue.use-case.work-fakes.ts';
import { issueRecord } from './dispatch-issue-execution.fakes.ts';
import { MemoryIssueExecutionJournal } from './dispatch-issue-journal.fakes.ts';

describe('CreateIssueUseCase fire binding', () => {
  test('the issue subfolder reaches the fire request', async () => {
    const fire = new StubIssueFire();
    const executions = new MemoryIssueExecutions();
    const useCase = buildUseCase({ fire, executions, source: sourceRecord() });

    await useCase.execute({
      orgId: ORG_ID,
      body: createBody({ workspaceSubpath: 'issues/abc12345' }),
    });

    expect(fire.requests).toHaveLength(1);
    expect(fire.requests[0]?.sourceId).toBe(SOURCE_ID);
    expect(fire.requests[0]?.workspaceSubpath).toBe('issues/abc12345');
  });

  test('issue without source fires unbound and never creates a worktree', async () => {
    const fire = new StubIssueFire();
    const executions = new MemoryIssueExecutions();
    const useCase = buildUseCase({ fire, executions, source: null });

    const response = await useCase.execute({
      orgId: ORG_ID,
      body: createBody({ sourceId: undefined }),
    });

    expect(fire.requests).toHaveLength(1);
    expect(fire.requests[0]?.sourceId).toBeUndefined();
    expect(fire.requests[0]?.worktreeId).toBeUndefined();
    expect(executions.single()?.worktreeId).toBeNull();
    expect(executions.single()?.state).toBe('active');
    expect(response.issue.assigneeKind).toBe('agent');
    expect(response.issue.assigneeActorId).not.toBeNull();
  });

  test('issue bound to a branch with no worktree and no matching checkout is held and notified', async () => {
    const fire = new StubIssueFire();
    const executions = new MemoryIssueExecutions();
    const useCase = buildUseCase({ fire, executions, source: sourceRecord() });

    const response = await useCase.execute({
      orgId: ORG_ID,
      body: createBody({ branch: 'feature/x' }),
    });

    expect(response.issue.statusKey).toBe('in_progress');
    expect(fire.requests).toHaveLength(0);
    expect(executions.single()).toBeNull();
  });
});

describe('CreateIssueUseCase label resolution', () => {
  function labelBody(labels: string[]): CreateIssueBody {
    return createBody({
      statusKey: 'backlog',
      assigneeAgentId: undefined,
      sourceId: undefined,
      labels,
    });
  }

  test('label title resolves to the label id on the stored record', async () => {
    const useCase = buildUseCase({
      fire: new StubIssueFire(),
      executions: new MemoryIssueExecutions(),
      source: null,
      labels: new MemoryLabels([labelRecord({})]),
    });

    const response = await useCase.execute({ orgId: ORG_ID, body: labelBody(['backend']) });

    expect(response.issue.labels).toEqual(['label-1']);
  });

  test('label id keeps working', async () => {
    const useCase = buildUseCase({
      fire: new StubIssueFire(),
      executions: new MemoryIssueExecutions(),
      source: null,
      labels: new MemoryLabels([labelRecord({})]),
    });

    const response = await useCase.execute({ orgId: ORG_ID, body: labelBody(['label-1']) });

    expect(response.issue.labels).toEqual(['label-1']);
  });

  test('unknown label fails with guidance to create it first', async () => {
    const useCase = buildUseCase({
      fire: new StubIssueFire(),
      executions: new MemoryIssueExecutions(),
      source: null,
      labels: new MemoryLabels([labelRecord({})]),
    });

    expect(useCase.execute({ orgId: ORG_ID, body: labelBody(['nope']) })).rejects.toThrow(
      'unknown label: nope (no label with this id or title; create it first with label action "create")',
    );
  });
});

describe('CreateIssueUseCase rule-assign run cap', () => {
  function executionRow(parts: Partial<IssueExecution> & { id: string }): IssueExecution {
    return {
      orgId: ORG_ID,
      issueId: 'issue-1',
      runId: 'run-1',
      agentId: 'agent-1',
      worktreeId: null,
      correlationId: 'issue:issue-1:in_progress:agent-1',
      leaseEpoch: 1,
      state: 'released',
      requestedStatus: 'in_progress',
      ruleId: null,
      profileId: null,
      createdAt: NOW,
      updatedAt: NOW,
      ...parts,
    };
  }

  test('a rule assign is automatic: the run cap on the journal suppresses the create dispatch', async () => {
    const fire = new StubIssueFire();
    const executions = new MemoryIssueExecutions();
    const issues = new MemoryIssues();
    await issues.insert(issueRecord({ statusKey: 'in_progress', sourceId: null, branch: null }));
    const assignRule: BoardRuleRecord = {
      id: 'rule-assign',
      trigger: { type: 'status_entered', statusKey: 'in_progress' },
      conditions: [],
      guards: [],
      actions: [{ type: 'assign', target: { kind: 'actor', actorId: 'actor-agent-1' } }],
      position: 0,
      enabled: true,
      createdByUserId: null,
      createdByActorId: null,
      createdAt: NOW,
    };
    const useCase = buildUseCase({
      fire,
      executions,
      source: null,
      issues,
      boards: new MemoryBoards({
        ...boardRecord(),
        maxRunsPerStatus: 2,
        rules: [assignRule],
      }),
      journal: new MemoryIssueExecutionJournal([
        executionRow({ id: 'exec-1', outcome: 'completed', settledAt: NOW }),
        executionRow({ id: 'exec-2', outcome: 'failed', settledAt: NOW, runId: 'run-2' }),
      ]),
    });

    const response = await useCase.commit({ orgId: ORG_ID, issueId: 'issue-1' });

    expect(fire.requests).toHaveLength(0);
    expect(response.issue.blockedReason).toBe('run cap reached: 2 runs in in_progress');
  });
});
