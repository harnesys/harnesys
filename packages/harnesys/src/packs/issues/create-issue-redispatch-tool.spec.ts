import { describe, expect, test } from 'bun:test';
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

function toolOf(tools: ToolDefinition[], name: string): ToolDefinition {
  const found = tools.find((entry) => entry.name === name);
  if (!found) {
    throw new Error(`missing tool ${name}`);
  }
  return found;
}

describe('issue_redispatch outcome', () => {
  test('returns outcome fields with a tool-row issue and documents the outcome shape', async () => {
    const tools = createIssueTools({
      issues: {
        redispatch: async () => ({
          issue: {
            id: 'issue-1',
            title: 'Card',
            statusKey: 'doing',
            assignee: {
              id: 'actor-1',
              kind: 'agent',
              displayName: 'Worker',
              handle: 'worker',
              avatar: 'data:image/png;base64,AAAA',
              color: null,
              status: 'active',
            },
            dispatch: { kind: 'agent', agentId: 'agent-1', actorId: 'actor-1', state: 'idle' },
          },
          outcome: 'thread-busy',
          retryAt: '2026-01-01T00:10:00.000Z',
          message: 'the issue thread is busy',
        }),
      } as never,
      resolveScope: () => scope,
    });
    const result = (await toolOf(tools, 'issue_redispatch').execute(
      { issueId: 'issue-1' },
      {} as never,
    )) as {
      issue: { id: string; assignee: Record<string, unknown> | null };
      outcome: string;
      retryAt: string | null;
      message: string | null;
    };
    expect(result.issue.id).toBe('issue-1');
    expect(result.issue.assignee).toEqual({
      id: 'actor-1',
      kind: 'agent',
      displayName: 'Worker',
      handle: 'worker',
    });
    expect(result.outcome).toBe('thread-busy');
    expect(result.retryAt).toBe('2026-01-01T00:10:00.000Z');
    expect(result.message).toBe('the issue thread is busy');
    expect(toolOf(tools, 'issue_redispatch').description).toContain('outcome');
    expect(toolOf(tools, 'issue_redispatch').description).toContain('thread-busy');
  });
});
