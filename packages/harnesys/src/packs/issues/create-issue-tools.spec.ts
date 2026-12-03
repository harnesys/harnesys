import { describe, expect, test } from 'bun:test';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { IssueAssignInput, IssueCreateInput } from '../../ports/issue-tracker.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { createIssueTools } from './create-issue-tools.ts';
import { createIssueWorkspaceTools } from './create-issue-workspace-tools.ts';

const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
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

function fakeIssues(captured: { create: IssueCreateInput[]; assign: IssueAssignInput[] }) {
  return {
    create: async (_scope: CapabilityScope, input: IssueCreateInput) => {
      captured.create.push(input);
      return { id: 'issue-1' };
    },
    assign: async (_scope: CapabilityScope, _issueId: string, input: IssueAssignInput) => {
      captured.assign.push(input);
      return { id: 'issue-1' };
    },
  } as never;
}

describe('issue tool assignment inputs', () => {
  test('issue_create forwards the deprecated agent alias without forcing a canonical actor', async () => {
    const captured: { create: IssueCreateInput[]; assign: IssueAssignInput[] } = {
      create: [],
      assign: [],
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
    const captured: { create: IssueCreateInput[]; assign: IssueAssignInput[] } = {
      create: [],
      assign: [],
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
