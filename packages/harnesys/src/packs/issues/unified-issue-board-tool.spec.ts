import { describe, expect, test } from 'bun:test';
import { issuesCapability } from './index.ts';
import { type Calls, ctx, fakeIssues, mustTool, scope } from './unified-tools.test-fixtures.ts';

describe('unified issue_board action routing', () => {
  test('routes issue_board and issue_board_rules actions to the legacy tools', async () => {
    const calls: Calls = { methods: [] };
    const watchdogCalls: unknown[] = [];
    const issues = fakeIssues(calls) as never;
    const created = issuesCapability.create({
      ports: {
        issues,
        watchdog: {
          setBoardWatchdog: async (...args: unknown[]) => {
            watchdogCalls.push(args);
            return { id: 'p-1', statuses: ['doing'] };
          },
        } as never,
      },
      spec: {} as never,
      scope,
    });
    const toolMap = new Map((created.tools ?? []).map((entry) => [entry.name, entry]));
    const board = mustTool(toolMap, 'issue_board');
    const rules = mustTool(toolMap, 'issue_board_rules');
    const listed = (await board.execute({ action: 'list' }, ctx)) as {
      items: Array<Record<string, unknown>>;
    };
    expect(listed.items[0]).toMatchObject({ id: 'b-1', ruleCount: 0 });
    expect(listed.items[0]).not.toHaveProperty('rules');
    await board.execute({ action: 'source_list' }, ctx);
    await board.execute({ action: 'create', name: 'B', template: 'dev' }, ctx);
    await board.execute(
      { action: 'status_add', boardId: 'b-1', key: 'review', label: 'Review' },
      ctx,
    );
    await board.execute({ action: 'label_list' }, ctx);
    await board.execute({ action: 'label_create', title: 'dev' }, ctx);
    await board.execute({ action: 'label_delete', labelId: 'label-dev', confirm: true }, ctx);
    await rules.execute(
      {
        action: 'rule_save',
        boardId: 'b-1',
        trigger: { type: 'status_entered', statusKey: 'doing' },
        actions: [{ type: 'set_status', statusKey: 'done' }],
      },
      ctx,
    );
    await rules.execute(
      {
        action: 'watchdog_set',
        boardId: '9f1c2b3e-1111-4111-8111-111111111111',
        statuses: ['doing'],
        steps: [
          {
            afterMinutes: 10,
            target: { kind: 'assignee' },
            action: { kind: 'notify' },
          },
        ],
      },
      ctx,
    );
    expect(calls.methods.map((entry) => entry.method)).toEqual([
      'listBoards',
      'listSources',
      'createBoard',
      'addBoardStatus',
      'listLabels',
      'createLabel',
      'deleteLabel',
      'listBoards',
      'saveBoardRule',
    ]);
    expect(watchdogCalls).toHaveLength(1);
    const statusCall = calls.methods.find((entry) => entry.method === 'addBoardStatus');
    expect(statusCall).toBeDefined();
    if (statusCall === undefined) {
      throw new Error('addBoardStatus was not called');
    }
    expect((statusCall.args[2] as { key: string }).key).toBe('review');
    expect(calls.methods.find((entry) => entry.method === 'createLabel')?.args[1]).toEqual({
      title: 'dev',
      color: undefined,
    });
    expect(calls.methods.find((entry) => entry.method === 'deleteLabel')?.args[1]).toBe(
      'label-dev',
    );
  });
});
