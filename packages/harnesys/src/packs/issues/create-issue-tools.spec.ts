import { describe, expect, test } from 'bun:test';
import type { BoardRulePreview, IssueNudgeOutcome, IssueNudgeResponse } from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  IssueAssignInput,
  IssueCreateInput,
  IssueMoveInput,
} from '../../ports/issue-tracker.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { createIssueTools } from './create-issue-tools.ts';
import { createIssueWorkspaceTools } from './create-issue-workspace-tools.ts';

const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  hostId: 'host-1',
  sourceIds: [],
  threadId: 'thread-1',
};

function toolOf(tools: ToolDefinition[], name: string): ToolDefinition {
  const found = tools.find((entry) => entry.name === name);
  if (!found) {
    throw new Error(`missing tool ${name}`);
  }
  return found;
}

function fakeIssues(captured: {
  create: IssueCreateInput[];
  assign: IssueAssignInput[];
  moves: IssueMoveInput[];
}) {
  return {
    listSources: async () => [],
    create: async (_scope: CapabilityScope, input: IssueCreateInput) => {
      captured.create.push(input);
      return { id: 'issue-1', title: input.title, statusKey: input.statusKey ?? 'todo' };
    },
    assign: async (_scope: CapabilityScope, _issueId: string, input: IssueAssignInput) => {
      captured.assign.push(input);
      return { id: 'issue-1' };
    },
    move: async (_scope: CapabilityScope, _issueId: string, input: IssueMoveInput) => {
      captured.moves.push(input);
      return { id: 'issue-1' };
    },
    previewMove: async (
      _scope: CapabilityScope,
      _issueId: string,
      input: IssueMoveInput,
    ): Promise<BoardRulePreview> => {
      return {
        assignee: null,
        executionProfileId: null,
        ruleId: null,
        targetStatusKey: input.to,
        finalStatusKey: input.to,
        addLabelIds: [],
        removeLabelIds: [],
        unassign: false,
        notifications: [],
        stopped: false,
        dispatch: 'fire',
        matchedRuleIds: [],
        skippedRules: [],
      };
    },
  } as never;
}

function nudgeResult(issueId: string, outcome: IssueNudgeOutcome): IssueNudgeResponse {
  return {
    issue: {
      id: issueId,
      title: issueId,
      statusKey: 'doing',
      assignee: {
        id: 'actor-1',
        kind: 'user',
        displayName: 'Ada',
        handle: 'ada',
        avatar: 'data:image/png;base64,AAAA',
        color: null,
        status: 'active',
      },
      assignedBy: null,
      createdBy: null,
    } as never,
    outcome,
    retryAt: outcome === 'thread-busy' ? '2026-01-01T00:10:00.000Z' : null,
    message: outcome === 'failed' ? 'launch failed' : null,
  };
}

describe('issue tool assignment inputs', () => {
  test('issue_create forwards the deprecated agent alias without forcing a canonical actor', async () => {
    const captured: { create: IssueCreateInput[]; assign: IssueAssignInput[]; moves: [] } = {
      create: [],
      assign: [],
      moves: [],
    };
    const tools = createIssueWorkspaceTools({
      issues: fakeIssues(captured),
      resolveScope: () => scope,
    });
    await toolOf(tools, 'issue_create').execute(
      { boardId: 'board-1', title: 'Alias', assigneeAgentId: 'agent-1' },
      {} as never,
    );
    expect(captured.create[0]?.assigneeAgentId).toBe('agent-1');
    expect(captured.create[0]?.assigneeActorId).toBeUndefined();
  });

  test('issue_assign forwards the explicit target and stopActiveRun', async () => {
    const captured: { create: []; assign: IssueAssignInput[]; moves: [] } = {
      create: [],
      assign: [],
      moves: [],
    };
    const tools = createIssueTools({
      issues: fakeIssues(captured),
      resolveScope: () => scope,
    });
    await toolOf(tools, 'issue_assign').execute(
      {
        issueId: 'issue-1',
        target: { kind: 'department-lead', departmentId: 'unit-1' },
        stopActiveRun: true,
      },
      {} as never,
    );
    expect(captured.assign[0]).toMatchObject({
      target: { kind: 'department-lead', departmentId: 'unit-1' },
      stopActiveRun: true,
    });
  });
});

describe('issue_create compact', () => {
  test('single create returns only the compact summary', async () => {
    const captured: { create: IssueCreateInput[]; assign: []; moves: [] } = {
      create: [],
      assign: [],
      moves: [],
    };
    const tools = createIssueWorkspaceTools({
      issues: fakeIssues(captured),
      resolveScope: () => scope,
    });
    const result = (await toolOf(tools, 'issue_create').execute(
      { boardId: 'board-1', title: 'Compact', statusKey: 'doing', compact: true },
      {} as never,
    )) as Record<string, unknown>;
    expect(result).toEqual({ id: 'issue-1', title: 'Compact', statusKey: 'doing' });
  });

  test('batch items are compact summaries, failed entries unchanged', async () => {
    const captured: { create: IssueCreateInput[]; assign: []; moves: [] } = {
      create: [],
      assign: [],
      moves: [],
    };
    const tools = createIssueWorkspaceTools({
      issues: fakeIssues(captured),
      resolveScope: () => scope,
    });
    const result = (await toolOf(tools, 'issue_create').execute(
      {
        boardId: 'board-1',
        compact: true,
        issues: [{ title: 'First' }, { title: 'Second' }],
      },
      {} as never,
    )) as { created: number; issues: unknown[]; failed: unknown[] };
    expect(result.issues).toEqual([
      { id: 'issue-1', title: 'First', statusKey: 'todo' },
      { id: 'issue-1', title: 'Second', statusKey: 'todo' },
    ]);
    expect(result.failed).toEqual([]);
  });

  test('batch duplicate clientKey counts as duplicate, not created', async () => {
    const capturedByKey = new Map<string, string>();
    const tools = createIssueWorkspaceTools({
      issues: {
        listSources: async () => [],
        create: async (_scope: CapabilityScope, input: IssueCreateInput) => {
          const duplicate = capturedByKey.get(input.clientKey ?? '');
          if (duplicate !== undefined) {
            return { id: duplicate, title: input.title, statusKey: 'todo', created: false };
          }
          const id = `issue-${capturedByKey.size + 1}`;
          capturedByKey.set(input.clientKey ?? '', id);
          return { id, title: input.title, statusKey: 'todo', created: true };
        },
      } as never,
      resolveScope: () => scope,
    });
    const result = (await toolOf(tools, 'issue_create').execute(
      {
        boardId: 'board-1',
        compact: true,
        issues: [
          { title: 'Morning', clientKey: 'cron-1' },
          { title: 'Morning again', clientKey: 'cron-1' },
        ],
      },
      {} as never,
    )) as {
      created: number;
      duplicates: number;
      issues: Array<{ id: string; created?: boolean }>;
      failed: unknown[];
    };
    expect(result.created).toBe(1);
    expect(result.duplicates).toBe(1);
    expect(result.issues).toHaveLength(2);
    expect(result.issues[0]).toMatchObject({ id: 'issue-1' });
    expect(result.issues[1]).toMatchObject({ id: 'issue-1', created: false });
    expect(result.failed).toEqual([]);
  });
});

describe('issue_nudge batch', () => {
  test('thread-busy, waiting and queued are deferred, never fired', async () => {
    const outcomes: Record<string, IssueNudgeOutcome> = {
      a: 'fired',
      b: 'thread-busy',
      c: 'waiting',
      d: 'failed',
      e: 'queued',
    };
    const tools = createIssueTools({
      issues: {
        nudge: async (_scope: CapabilityScope, issueId: string) =>
          nudgeResult(issueId, outcomes[issueId] ?? 'failed'),
      } as never,
      resolveScope: () => scope,
    });
    const result = (await toolOf(tools, 'issue_nudge').execute(
      { issueIds: ['a', 'b', 'c', 'd', 'e'] },
      {} as never,
    )) as {
      fired: number;
      deferred: number;
      failed: number;
      results: IssueNudgeResponse[];
      errors: unknown[];
    };
    expect(result.fired).toBe(1);
    expect(result.deferred).toBe(3);
    expect(result.failed).toBe(1);
    expect(result.results.map((row) => row.outcome)).toEqual([
      'fired',
      'thread-busy',
      'waiting',
      'failed',
      'queued',
    ]);
    expect(result.errors).toEqual([]);
    expect(toolOf(tools, 'issue_nudge').description).toContain('run-concurrency queue');
    const issueGet = toolOf(tools, 'issue_get').description;
    expect(issueGet).toContain('queued');
    expect(issueGet).toContain('reasonCode capacity');
  });
});

describe('issue_move preview', () => {
  test('returns the preview without moving or commenting', async () => {
    const captured: { create: []; assign: []; moves: IssueMoveInput[] } = {
      create: [],
      assign: [],
      moves: [],
    };
    const tools = createIssueTools({
      issues: fakeIssues(captured),
      resolveScope: () => scope,
    });
    const result = (await toolOf(tools, 'issue_move').execute(
      {
        issueId: 'issue-1',
        to: 'done',
        preview: true,
        comment: 'must not be written',
      },
      {} as never,
    )) as BoardRulePreview;
    expect(result.targetStatusKey).toBe('done');
    expect(result.dispatch).toBe('fire');
    expect(captured.moves).toEqual([]);
  });

  test('rejects preview with a moves batch', async () => {
    const captured: { create: []; assign: []; moves: IssueMoveInput[] } = {
      create: [],
      assign: [],
      moves: [],
    };
    const tools = createIssueTools({
      issues: fakeIssues(captured),
      resolveScope: () => scope,
    });
    expect(
      await toolOf(tools, 'issue_move').execute(
        { preview: true, moves: [{ issueId: 'issue-1', to: 'done' }] },
        {} as never,
      ),
    ).toEqual({ error: 'preview supports one issueId/to, not moves' });
  });
});

describe('issue_nudge tool payload', () => {
  const avatarBearingTools = () =>
    createIssueTools({
      issues: {
        nudge: async (_scope: CapabilityScope, issueId: string) => nudgeResult(issueId, 'fired'),
      } as never,
      resolveScope: () => scope,
    });

  test('a single nudge echoes the issue without avatar-bearing actor refs', async () => {
    const result = await toolOf(avatarBearingTools(), 'issue_nudge').execute(
      { issueId: 'a' },
      {} as never,
    );
    expect(JSON.stringify(result)).not.toContain('avatar');
    expect(result).toMatchObject({
      issue: { assignee: { id: 'actor-1', displayName: 'Ada', handle: 'ada' } },
      outcome: 'fired',
    });
  });

  test('a nudge batch strips avatar-bearing actor refs from every result row', async () => {
    const result = (await toolOf(avatarBearingTools(), 'issue_nudge').execute(
      { issueIds: ['a', 'b'] },
      {} as never,
    )) as { results: Array<{ issue: { assignee: unknown } }> };
    expect(JSON.stringify(result)).not.toContain('avatar');
    expect(result.results).toHaveLength(2);
    expect(result.results[0]?.issue.assignee).toEqual({
      id: 'actor-1',
      kind: 'user',
      displayName: 'Ada',
      handle: 'ada',
    });
  });
});
