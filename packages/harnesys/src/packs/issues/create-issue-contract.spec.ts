import { describe, expect, test } from 'bun:test';
import { validateToolInput } from '../../application/tool-registry.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { IssueCreateInput } from '../../ports/issue-tracker.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { createIssueWorkspaceTools } from './create-issue-workspace-tools.ts';
import { issuesCapability } from './index.ts';

const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  hostId: 'host-1',
  sourceIds: [],
  threadId: 'thread-1',
};

const connectedRepo = {
  name: 'storefront',
  path: '/srv/repos/storefront',
  pathKind: 'local' as const,
  defaultBranch: 'main',
  isDefault: false,
  host: 'host-1',
  hostUnavailable: false,
};

function toolOf(tools: ToolDefinition[], name: string): ToolDefinition {
  const found = tools.find((entry) => entry.name === name);
  if (!found) {
    throw new Error(`missing tool ${name}`);
  }
  return found;
}

function createTool(
  captured: IssueCreateInput[],
  overrides: {
    listSources?: () => Promise<unknown[]>;
    create?: (input: IssueCreateInput) => Promise<Record<string, unknown>>;
  } = {},
) {
  const tools = createIssueWorkspaceTools({
    issues: {
      listSources: overrides.listSources ?? (async () => []),
      create: async (_scope: CapabilityScope, input: IssueCreateInput) => {
        captured.push(input);
        if (overrides.create) {
          return await overrides.create(input);
        }
        return {
          id: `issue-${captured.length}`,
          title: input.title,
          statusKey: input.statusKey ?? 'todo',
          created: true,
          sourceName: input.sourcePath === undefined ? null : 'storefront',
          sourcePath: input.sourcePath ?? null,
        };
      },
    } as never,
    resolveScope: () => scope,
  });
  return toolOf(tools, 'issue_create');
}

const schemaOf = (t: ToolDefinition) =>
  t.input as {
    properties: Record<string, Record<string, unknown>> & {
      issues: {
        items: {
          properties: Record<string, Record<string, unknown>>;
          required: string[];
        };
      };
    };
  };

describe('issue_create slim contract', () => {
  test('description and schema stay compact while naming the owning reference', () => {
    const t = createTool([]);
    const schema = JSON.stringify(t.input);
    expect(t.description).toContain('issue-ops references/issue-create.md');
    expect(t.description).toContain('issues batch');
    expect(t.description).toContain('fireSuppressed');
    expect(t.description).toContain('clientKey');
    expect(t.description.length + schema.length).toBeLessThan(4000);
  });

  test('schema keeps fields, types, enums, limits and required fields', () => {
    const t = createTool([]);
    const props = schemaOf(t).properties;
    expect(props.title).toMatchObject({ type: 'string' });
    expect(props.priority).toMatchObject({ type: 'integer', minimum: 1, maximum: 4 });
    expect(props.type?.enum).toContain('bug');
    expect(props.clientKey).toMatchObject({ type: 'string', maxLength: 128 });
    expect(props.dependencies).toMatchObject({
      type: 'array',
      items: {
        required: ['dependsOnIssueId'],
        properties: { type: { enum: ['blocks', 'relates', 'duplicate'] } },
      },
    });
    expect(props.labels).toMatchObject({ type: 'array', items: { type: 'string' } });
    expect(props.compact).toMatchObject({ type: 'boolean' });
    expect(props.issues?.items.required).toEqual(['title']);
    for (const field of [
      'boardId',
      'title',
      'description',
      'statusKey',
      'priority',
      'type',
      'labels',
      'assigneeActorId',
      'assigneeAgentId',
      'parentIssueId',
      'startDate',
      'dueDate',
      'sourcePath',
      'workspaceSubpath',
      'branch',
      'worktreeOnStatus',
      'clientKey',
      'dependencies',
    ]) {
      expect(props.issues?.items.properties[field]).toBeDefined();
    }
  });

  test('schema validation still rejects bad values after slimming', () => {
    const input = createTool([]).input;
    expect(validateToolInput(input, { boardId: 'b', title: 'ok' })).toEqual({ ok: true });
    expect(validateToolInput(input, { boardId: 'b', title: 'ok', priority: 5 }).ok).toBe(false);
    expect(validateToolInput(input, { boardId: 'b', title: 'ok', type: 'nope' }).ok).toBe(false);
    expect(
      validateToolInput(input, {
        boardId: 'b',
        title: 'ok',
        dependencies: [{ dependsOnIssueId: 'i', type: 'nope' }],
      }).ok,
    ).toBe(false);
    expect(
      validateToolInput(input, { boardId: 'b', title: 'ok', clientKey: 'x'.repeat(129) }).ok,
    ).toBe(false);
    expect(validateToolInput(input, { boardId: 'b', issues: [{}] }).ok).toBe(false);
    expect(validateToolInput(input, { boardId: 'b', title: 'ok', extra: true }).ok).toBe(false);
  });

  test('meta description is compact and points to the same reference', () => {
    const meta = issuesCapability.meta.tools.find((entry) => entry.name === 'issue_create');
    expect(meta?.description).toContain('issue-ops references/issue-create.md');
    expect((meta?.description ?? '').length).toBeLessThan(600);
  });
});

describe('issue_create single', () => {
  test('forwards every field including labels, JSON dependencies and worktree binding', async () => {
    const created: IssueCreateInput[] = [];
    const t = createTool(created);
    const result = await t.execute(
      {
        boardId: 'board-1',
        title: 'Fix checkout retry',
        description: 'Retries double-charge.',
        statusKey: 'doing',
        priority: 2,
        type: 'bug',
        labels: ['bug', 'label-id'],
        assigneeActorId: 'actor-1',
        parentIssueId: 'issue-parent',
        startDate: '2026-03-03',
        dueDate: '2026-03-05',
        sourcePath: '/srv/repos/storefront',
        workspaceSubpath: 'packages/web',
        branch: 'fix/checkout',
        worktreeOnStatus: 'doing',
        clientKey: 'checkout-retry-1',
        dependencies: [{ dependsOnIssueId: 'issue-blocker', type: 'blocks' }],
      },
      {} as never,
    );
    expect(result).toMatchObject({
      id: 'issue-1',
      title: 'Fix checkout retry',
      statusKey: 'doing',
    });
    expect(created[0]).toMatchObject({
      boardId: 'board-1',
      title: 'Fix checkout retry',
      labels: ['bug', 'label-id'],
      assigneeActorId: 'actor-1',
      parentIssueId: 'issue-parent',
      startDate: '2026-03-03',
      dueDate: '2026-03-05',
      sourcePath: '/srv/repos/storefront',
      workspaceSubpath: 'packages/web',
      branch: 'fix/checkout',
      worktreeOnStatus: 'doing',
      clientKey: 'checkout-retry-1',
      dependencies: [{ dependsOnIssueId: 'issue-blocker', type: 'blocks' }],
    });
  });

  test('adds the source warning when a connected repo exists and sourcePath is omitted', async () => {
    const created: IssueCreateInput[] = [];
    const t = createTool(created, { listSources: async () => [connectedRepo] });
    const result = (await t.execute(
      { boardId: 'board-1', title: 'Unsourced', compact: true },
      {} as never,
    )) as { warning?: string };
    expect(result.warning).toContain('storefront');
    expect(result.warning).toContain('sourcePath');
  });
});

describe('issue_create validation after slimming', () => {
  test('single create needs boardId and title', async () => {
    const t = createTool([]);
    expect(await t.execute({ boardId: 'board-1' }, {} as never)).toEqual({
      error: 'Provide boardId and title, or an issues array',
    });
    expect(await t.execute({ title: 'No board' }, {} as never)).toEqual({
      error: 'Provide boardId and title, or an issues array',
    });
  });

  test('rejects title together with issues', async () => {
    const t = createTool([]);
    expect(
      await t.execute({ title: 'Top', issues: [{ boardId: 'b', title: 'Entry' }] }, {} as never),
    ).toEqual({ error: 'Provide either title or issues, not both' });
  });

  test('rejects an empty batch', async () => {
    const t = createTool([]);
    expect(await t.execute({ boardId: 'board-1', issues: [] }, {} as never)).toEqual({
      error: 'issues is empty',
    });
  });

  test('batch reports a blank title per entry and still creates valid entries', async () => {
    const created: IssueCreateInput[] = [];
    const t = createTool(created, { listSources: async () => [] });
    const result = (await t.execute(
      {
        boardId: 'board-1',
        issues: [
          { title: 'No board override' },
          { title: '   ' },
          { title: 'Valid', statusKey: 'doing' },
        ],
      },
      {} as never,
    )) as {
      created: number;
      issues: Array<{ title: string }>;
      failed: Array<{ title: string; error: string }>;
    };
    expect(result.created).toBe(2);
    expect(result.issues.map((entry) => entry.title)).toEqual(['No board override', 'Valid']);
    expect(result.failed).toEqual([
      {
        title: '   ',
        error: 'issues[1]: title must be a non-empty string (issue_create title is required)',
      },
    ]);
    expect(created.map((entry) => entry.title)).toEqual(['No board override', 'Valid']);
  });

  test('batch entry without boardId or default fails that entry with a clear error', async () => {
    const t = createTool([]);
    const result = (await t.execute({ issues: [{ title: 'Orphan' }] }, {} as never)) as {
      created: number;
      issues: unknown[];
      failed: Array<{ title: string; error: string }>;
    };
    expect(result.created).toBe(0);
    expect(result.issues).toEqual([]);
    expect(result.failed).toEqual([
      {
        title: 'Orphan',
        error: 'entry needs boardId, or pass a top-level boardId as the batch default',
      },
    ]);
  });

  test('rejects both assigneeActorId and deprecated assigneeAgentId', async () => {
    const t = createTool([]);
    expect(
      await t.execute(
        { boardId: 'board-1', title: 'Both', assigneeActorId: 'a', assigneeAgentId: 'b' },
        {} as never,
      ),
    ).toEqual({
      error: 'issue_create: provide either assigneeActorId or assigneeAgentId, not both',
    });
  });

  test('worktreeOnStatus requires sourcePath and branch, including via batch defaults', async () => {
    const t = createTool([]);
    expect(
      await t.execute(
        { boardId: 'board-1', title: 'Worktree', worktreeOnStatus: 'doing' },
        {} as never,
      ),
    ).toEqual({
      error:
        'issue_create: worktreeOnStatus requires sourcePath and branch; pass both on the issue or as batch defaults',
    });
    const created: IssueCreateInput[] = [];
    const batch = await createTool(created).execute(
      {
        boardId: 'board-1',
        sourcePath: '/srv/repos/storefront',
        branch: 'fix/checkout',
        issues: [{ title: 'Worktree via defaults', worktreeOnStatus: 'doing' }],
      },
      {} as never,
    );
    expect(batch).toMatchObject({ created: 1, failed: [] });
    expect(created[0]).toMatchObject({ worktreeOnStatus: 'doing', branch: 'fix/checkout' });
  });
});
