import { describe, expect, test } from 'bun:test';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { IssueCreateInput } from '../../ports/issue-tracker.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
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

describe('issue_create batch defaults', () => {
  test('entries inherit top-level fields while their own values win', async () => {
    const created: IssueCreateInput[] = [];
    const tools = createIssueWorkspaceTools({
      issues: {
        listSources: async () => [],
        create: async (_scope: CapabilityScope, input: IssueCreateInput) => {
          created.push(input);
          return { id: `issue-${created.length}`, title: input.title, statusKey: 'todo' };
        },
      } as never,
      resolveScope: () => scope,
    });
    await toolOf(tools, 'issue_create').execute(
      {
        boardId: 'board-1',
        statusKey: 'doing',
        sourcePath: '/repo',
        issues: [
          { title: 'Inherits' },
          { title: 'Overrides', statusKey: 'review', sourcePath: '/other' },
        ],
      },
      {} as never,
    );
    expect(
      created.map((entry) => ({ statusKey: entry.statusKey, sourcePath: entry.sourcePath })),
    ).toEqual([
      { statusKey: 'doing', sourcePath: '/repo' },
      { statusKey: 'review', sourcePath: '/other' },
    ]);
  });
});
