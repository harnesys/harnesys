import { describe, expect, test } from 'bun:test';
import { serializeToolOutput } from '../../application/clip-tool-output.ts';
import { sortIssueRecords } from '../../application/issue-list-order.ts';
import { issueMatchesSearch } from '../../application/issue-search.ts';
import { DEFAULT_TOOL_OUTPUT_MAX_CHARS } from '../../constants.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { IssueListFilter, IssueRecord } from '../../ports/issue-tracker.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { createIssueListTool } from './create-issue-list-tool.ts';

function toolOf(tools: ToolDefinition[], name: string): ToolDefinition {
  const found = tools.find((entry) => entry.name === name);
  if (!found) {
    throw new Error(`missing tool ${name}`);
  }
  return found;
}

const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  hostId: 'host-1',
  sourceIds: [],
  threadId: 'thread-1',
};

function listRecord(index: number, over: Partial<IssueRecord> = {}): IssueRecord {
  const id = `issue-${String(index)}`;
  return {
    id,
    boardId: 'board-1',
    title: `Card ${String(index)}`,
    description: `description ${String(index)}`,
    statusKey: 'todo',
    priority: 2,
    type: 'task',
    assigneeAgentId: null,
    assigneeActorId: null,
    assigneeKind: 'none',
    assignee: null,
    assignedBy: null,
    createdBy: null,
    dispatch: { kind: 'none' },
    labels: [],
    parentIssueId: null,
    startDate: null,
    dueDate: null,
    closedAt: null,
    fireTrail: [],
    sourceName: null,
    sourcePath: null,
    workspaceSubpath: null,
    branch: null,
    worktreeOnStatus: null,
    worktree: null,
    archivedAt: null,
    createdAt: `2026-01-${String(index).padStart(2, '0')}T00:00:00.000Z`,
    updatedAt: `2026-01-${String(index).padStart(2, '0')}T00:00:00.000Z`,
    ...over,
  };
}

const AVATAR_REF = {
  id: 'actor-1',
  kind: 'agent' as const,
  displayName: 'Worker',
  handle: 'worker',
  avatar: 'data:image/png;base64,QUJDREVGQUJDREVGQUJDREVG',
  color: '#123456',
  status: 'active' as const,
};

function listIssues(rows: IssueRecord[]) {
  return {
    list: async (_scope: CapabilityScope, filter?: IssueListFilter): Promise<IssueRecord[]> => {
      const matched = rows
        .filter((issue) => (filter?.includeArchived ? true : issue.archivedAt === null))
        .filter((issue) => issueMatchesSearch(issue, filter?.query));
      return sortIssueRecords(matched, filter?.sort, filter?.dir);
    },
  } as never;
}

const idsOf = (page: ListEnvelope) => (page.items ?? []).map((row) => row.id);

interface CompactListRow {
  id: string;
  title: string;
  statusKey: string;
  assignee: { id: string; kind: string; displayName: string; handle?: string | null } | null;
  updatedAt: string;
}

interface ListEnvelope {
  filters?: Record<string, unknown>;
  count?: number;
  total?: number;
  offset?: number;
  items?: Array<IssueRecord | CompactListRow>;
  nextOffset?: number;
  note?: string;
  error?: string;
}

function runList(input: Record<string, unknown>, rows: IssueRecord[]): Promise<ListEnvelope> {
  const tools = [
    createIssueListTool({
      issues: listIssues(rows),
      resolveScope: () => scope,
    }),
  ];
  return toolOf(tools, 'issue_list').execute(input, {} as never) as Promise<ListEnvelope>;
}

describe('issue_list listing contract', () => {
  const seeded = [
    listRecord(3, { priority: 1 }),
    listRecord(1, { priority: 3 }),
    listRecord(2, { priority: 1 }),
    listRecord(5, { priority: 1 }),
    listRecord(4, { priority: 2 }),
  ];

  test('tool rows drop actor avatars: no avatar substring in the serialized result', async () => {
    const withActors = seeded.map((row, index) => ({
      ...row,
      assignee: { ...AVATAR_REF, id: `actor-${String(index)}` },
      assignedBy: AVATAR_REF,
      createdBy: { ...AVATAR_REF, kind: 'user' as const, handle: null },
    }));
    const result = await runList({}, withActors);
    expect('error' in result).toBe(false);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('avatar');
    expect(serialized).not.toContain('base64');
    expect(serialized).not.toContain('chars omitted');
    const first = result.items?.[0] as IssueRecord | undefined;
    expect(first?.assignee).toEqual({
      id: 'actor-1',
      kind: 'agent',
      displayName: 'Worker',
      handle: 'worker',
    });
    const keptKeys = ['displayName', 'handle', 'id', 'kind'];
    expect(Object.keys(first?.assignee ?? {}).sort()).toEqual(keptKeys);
    expect(Object.keys(first?.assignedBy ?? {}).sort()).toEqual(keptKeys);
    expect(first?.assignedBy).toMatchObject({
      id: 'actor-1',
      kind: 'agent',
      displayName: 'Worker',
      handle: 'worker',
    });
    expect(first?.createdBy).toMatchObject({
      id: 'actor-1',
      kind: 'user',
      displayName: 'Worker',
      handle: null,
    });
  });

  test('compact rows keep board fields only: no description, no run detail', async () => {
    const rows = [
      listRecord(1, {
        description: 'd'.repeat(5_000),
        fireTrail: [{ agentId: 'agent-1', statusKey: 'todo', reason: 'rule', at: '2026-01-01' }],
        assignee: AVATAR_REF,
      }),
    ];
    const compact = await runList({ compact: true }, rows);
    expect(compact.items).toEqual([
      {
        id: 'issue-1',
        title: 'Card 1',
        statusKey: 'todo',
        assignee: { id: 'actor-1', kind: 'agent', displayName: 'Worker', handle: 'worker' },
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
    expect(Object.keys(compact.items?.[0] ?? {}).sort()).toEqual([
      'assignee',
      'id',
      'statusKey',
      'title',
      'updatedAt',
    ]);
    const full = await runList({}, rows);
    expect(JSON.stringify(full.items?.[0])).toContain('d'.repeat(5_000));
    expect('compact' in (full.filters ?? {})).toBe(false);
  });

  test('compact rows fit a whole board page where full rows would paginate', async () => {
    const board = Array.from({ length: 40 }, (_unused, index) =>
      listRecord(index + 1, { description: 'detail '.repeat(500) }),
    );
    const full = await runList({}, board);
    expect(full.count).toBeLessThan(board.length);
    expect(full.nextOffset).toBeDefined();
    const compact = await runList({ compact: true }, board);
    expect('error' in compact).toBe(false);
    expect(compact.count).toBe(board.length);
    expect(compact.total).toBe(board.length);
    expect(compact.nextOffset).toBeUndefined();
  });

  test('default order is createdAt asc, not the storage order', async () => {
    const result = await runList({}, seeded);
    expect(idsOf(result)).toEqual(['issue-1', 'issue-2', 'issue-3', 'issue-4', 'issue-5']);
  });

  test('sort=dir applies: createdAt desc and priority ties break by createdAt then id', async () => {
    const desc = await runList({ sort: 'createdAt', dir: 'desc' }, seeded);
    expect(idsOf(desc)).toEqual(['issue-5', 'issue-4', 'issue-3', 'issue-2', 'issue-1']);
    const byPriority = await runList({ sort: 'priority' }, seeded);
    expect(idsOf(byPriority)).toEqual(['issue-2', 'issue-3', 'issue-5', 'issue-4', 'issue-1']);
  });

  test('offset paging exhausts whole rows and total stays stable across pages', async () => {
    const seven = Array.from({ length: 7 }, (_, index) => listRecord(index + 1));
    const seen: string[] = [];
    let offset = 0;
    for (let page = 0; page < 10; page += 1) {
      const result = await runList({ limit: 3, offset }, seven);
      expect(result.total).toBe(7);
      expect(result.count).toBe(result.items?.length);
      expect(result.count).toBeLessThanOrEqual(3);
      for (const row of result.items ?? []) {
        expect(seen).not.toContain(row.id);
        seen.push(row.id);
        const source = seven.find((issue) => issue.id === row.id) as IssueRecord;
        expect(row).toEqual(source);
      }
      if (result.nextOffset === undefined) {
        break;
      }
      offset = result.nextOffset;
    }
    expect(seen).toEqual(seven.map((row) => row.id));
    const last = await runList({ limit: 3, offset: 6 }, seven);
    expect(idsOf(last)).toEqual(['issue-7']);
    expect(last.nextOffset).toBeUndefined();
    expect(last.note).toBe('showing 1 of 7; this is the last page');
  });

  test('the row budget ends a page early and nextOffset continues with whole rows', async () => {
    const fat = [
      listRecord(1, { description: 'd'.repeat(40_000) }),
      listRecord(2, { description: 'e'.repeat(40_000) }),
    ];
    const page = await runList({}, fat);
    expect(page.count).toBe(1);
    expect(page.total).toBe(2);
    expect(page.nextOffset).toBe(1);
    expect(page.note).toContain('continue with offset=1');
    const rest = await runList({ offset: 1 }, fat);
    expect(rest.count).toBe(1);
    expect(JSON.stringify(rest.items?.[0])).toContain('e'.repeat(40_000));
  });

  test('a full page serializes under the transport limit with pretty JSON', async () => {
    const realistic = Array.from({ length: 17 }, (_unused, index) =>
      listRecord(index + 1, { description: 'body '.repeat(400) }),
    );
    const page = await runList({}, realistic);
    expect('error' in page).toBe(false);
    const serialized = serializeToolOutput(page);
    expect(serialized.length).toBeLessThanOrEqual(DEFAULT_TOOL_OUTPUT_MAX_CHARS);
    expect(serialized).not.toContain('chars omitted');
  });

  test('offset beyond total fails with the discovery listing bounds error', async () => {
    const beyond = await runList({ offset: 5 }, seeded);
    expect(beyond).toEqual({
      error: 'offset 5 is beyond this listing (total 5); use offset 0..4 or narrow with filters',
    });
    const atTotal = await runList({ offset: 5, limit: 1 }, seeded);
    expect(atTotal.error).toBe(
      'offset 5 is beyond this listing (total 5); use offset 0..4 or narrow with filters',
    );
  });

  test('invalid sort/dir/limit/offset reuse the discovery error family', async () => {
    expect((await runList({ sort: 'closedAt' }, seeded)).error).toBe(
      'invalid sort "closedAt"; valid: createdAt, updatedAt, priority, title',
    );
    expect((await runList({ dir: 'down' }, seeded)).error).toBe(
      'invalid dir "down"; valid: asc, desc',
    );
    expect((await runList({ limit: 0 }, seeded)).error).toBe('limit must be an integer 1..200');
    expect((await runList({ limit: 201 }, seeded)).error).toBe('limit must be an integer 1..200');
    expect((await runList({ offset: -1 }, seeded)).error).toBe(
      'offset must be an integer 0 or greater',
    );
  });

  test('query narrows by title and description and echoes in filters', async () => {
    const rows = [
      listRecord(1, { title: 'Fix login', description: 'Token refresh loop' }),
      listRecord(2, { title: 'Invoice export', description: 'Monthly CSV' }),
    ];
    const title = await runList({ query: 'logi' }, rows);
    expect(title.items?.map((row) => row.id)).toEqual(['issue-1']);
    expect(title.filters).toEqual({ query: 'logi' });
    const description = await runList({ query: 'token csv' }, rows);
    expect(description.total).toBe(0);
    const both = await runList({ query: 'monthly export' }, rows);
    expect(both.items?.map((row) => row.id)).toEqual(['issue-2']);
    expect((await runList({ query: 'x'.repeat(201) }, rows)).error).toBe(
      'query must be at most 200 characters',
    );
    expect((await runList({ query: 42 }, rows)).error).toBe('query must be a string');
    expect((await runList({ query: '   ' }, rows)).filters).toEqual({});
  });

  test('filters echo only non-default narrowing and the empty listing keeps a note', async () => {
    const plain = await runList({}, seeded);
    expect(plain.filters).toEqual({});
    const narrowed = await runList(
      { boardId: 'board-1', priority: 3, sort: 'priority', dir: 'desc', includeArchived: true },
      seeded,
    );
    expect(narrowed.filters).toEqual({
      boardId: 'board-1',
      priority: 3,
      includeArchived: true,
      sort: 'priority',
      dir: 'desc',
    });
    const empty = await runList({ statusKey: 'nope' }, []);
    expect(empty).toMatchObject({
      filters: { statusKey: 'nope' },
      count: 0,
      total: 0,
      offset: 0,
      items: [],
      note: 'no issues match these filters; call issue_list() without filters or pass includeArchived:true to see archived cards',
    });
  });
});
