import { describe, expect, test } from 'bun:test';
import { validateToolInput } from '../../application/tool-registry.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { createIssueTools } from './create-issue-tools.ts';

const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  hostId: 'host-1',
  sourceIds: [],
  threadId: 'thread-1',
};

function detailOf() {
  return {
    issue: {
      id: 'issue-1',
      boardId: 'board-1',
      title: 'Card',
      description: 'Body',
      statusKey: 'doing',
      next: { onSettle: [], onStatusEntry: [], watchdog: null, cap: null },
      dispatch: { kind: 'agent', state: 'idle', runId: null },
    },
    comments: [{ id: 'comment-1', body: 'hello' }],
    subtasks: [{ id: 'subtask-1' }],
    dependencies: [{ issueId: 'issue-2' }],
    dependents: [{ issueId: 'issue-3' }],
    attachments: [{ id: 'attachment-1' }],
    rules: [{ id: 'rule-1' }],
    escalation: null,
    lastEscalation: null,
    scriptRuns: [{ id: 'script-run-1' }],
    workflowRuns: [{ id: 'workflow-run-1' }],
  };
}

function setup() {
  const detail = detailOf();
  const calls: Array<{ issueId: string; options: unknown }> = [];
  const tools = createIssueTools({
    issues: {
      get: async (_scope: CapabilityScope, issueId: string, options?: unknown) => {
        calls.push({ issueId, options });
        return detail as never;
      },
    } as never,
    resolveScope: () => scope,
  });
  const tool = tools.find((entry) => entry.name === 'issue_get') as ToolDefinition;
  return { detail, calls, tool };
}

describe('issue_get projection', () => {
  test('returns the raw detail unchanged without include', async () => {
    const { detail, calls, tool } = setup();
    const out = await tool.execute({ issueId: 'issue-1', statusKey: 'done' }, {} as never);
    expect(out).toBe(detail);
    expect(calls).toEqual([{ issueId: 'issue-1', options: { statusKey: 'done' } }]);
  });

  test('projects to selected top-level sections and keeps next/dispatch only when listed', async () => {
    const { detail, tool } = setup();
    const out = (await tool.execute(
      { issueId: 'issue-1', include: ['comments', 'scriptRuns', 'next', 'comments'] },
      {} as never,
    )) as Record<string, unknown>;
    expect(out).toEqual({
      issue: {
        id: 'issue-1',
        boardId: 'board-1',
        title: 'Card',
        description: 'Body',
        statusKey: 'doing',
        next: detail.issue.next,
      },
      comments: detail.comments,
      scriptRuns: detail.scriptRuns,
    });
    expect(out.issue).not.toHaveProperty('dispatch');
    expect(out).not.toHaveProperty('subtasks');
    expect(out).not.toHaveProperty('next');
    expect(out).not.toHaveProperty('dispatch');
  });

  test('empty include returns only the core issue without next or dispatch', async () => {
    const { tool } = setup();
    const out = await tool.execute({ issueId: 'issue-1', include: [] }, {} as never);
    expect(out).toEqual({
      issue: {
        id: 'issue-1',
        boardId: 'board-1',
        title: 'Card',
        description: 'Body',
        statusKey: 'doing',
      },
    });
  });

  test('rejects unknown include tokens in schema and handler', async () => {
    const { calls, tool } = setup();
    expect(validateToolInput(tool.input, { issueId: 'issue-1', include: ['core'] }).ok).toBe(false);
    expect(
      validateToolInput(tool.input, { issueId: 'issue-1', include: ['comments'], bogus: true }).ok,
    ).toBe(false);
    expect(tool.input).toMatchObject({ additionalProperties: false });
    const out = (await tool.execute({ issueId: 'issue-1', include: ['core'] }, {} as never)) as {
      error: string;
    };
    expect(out.error).toContain('invalid include');
    expect(out.error).toContain('comments');
    expect(out.error).toContain('dispatch');
    expect(calls).toEqual([]);
  });
});
