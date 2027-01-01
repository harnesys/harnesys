import { describe, expect, test } from 'bun:test';
import { type Calls, ctx, mustTool, toolsOf } from './unified-tools.test-fixtures.ts';

describe('unified issue action routing', () => {
  test('routes the 5 issue action tools to the matching legacy handlers', async () => {
    const calls: Calls = { methods: [] };
    const tools = toolsOf(calls);
    const issue = mustTool(tools, 'issue');
    const write = mustTool(tools, 'issue_write');
    const edit = mustTool(tools, 'issue_edit');
    const dispatch = mustTool(tools, 'issue_dispatch');
    const links = mustTool(tools, 'issue_links');
    await issue.execute({ action: 'get', issueId: 'i-1' }, ctx);
    await issue.execute({ action: 'list', boardId: 'b-1' }, ctx);
    await issue.execute({ action: 'comment', issueId: 'i-1', body: 'hi' }, ctx);
    await issue.execute(
      { action: 'verdict', issueId: '11111111-1111-4111-8111-111111111111', verdict: 'approved' },
      ctx,
    );
    await write.execute({ action: 'create', boardId: 'b-1', title: 'T', sourcePath: '/repo' }, ctx);
    await edit.execute({ action: 'update', issueId: 'i-1', title: 'New' }, ctx);
    await edit.execute({ action: 'move', issueId: 'i-1', to: 'done' }, ctx);
    await edit.execute({ action: 'archive', issueId: 'i-1' }, ctx);
    await edit.execute({ action: 'unarchive', issueIds: ['i-1', 'i-2'] }, ctx);
    await dispatch.execute(
      {
        action: 'assign',
        issueId: 'i-1',
        target: { kind: 'actor', actorId: 'a-1' },
      },
      ctx,
    );
    await dispatch.execute({ action: 'nudge', issueId: 'i-1' }, ctx);
    await dispatch.execute({ action: 'redispatch', issueId: 'i-1' }, ctx);
    await dispatch.execute({ action: 'escalate', issueId: 'i-1', fire: true, confirm: true }, ctx);
    await dispatch.execute({ action: 'escalate', issueId: 'i-1' }, ctx);
    await links.execute(
      {
        action: 'dependency_add',
        issueId: 'i-1',
        dependsOnIssueId: 'i-2',
        dependencyType: 'blocks',
      },
      ctx,
    );
    await links.execute(
      {
        action: 'dependency_remove',
        links: [{ issueId: 'i-1', dependsOnIssueId: 'i-2', dependencyType: 'relates' }],
      },
      ctx,
    );
    await links.execute(
      { action: 'attachment_add', issueId: 'i-1', filePath: 'a.txt', sourceRoot: '/repo' },
      ctx,
    );
    expect(calls.methods.map((entry) => entry.method)).toEqual([
      'get',
      'list',
      'comment',
      'recordVerdict',
      'create',
      'update',
      'move',
      'archive',
      'archive',
      'archive',
      'assign',
      'nudge',
      'redispatch',
      'fireEscalation',
      'previewEscalation',
      'addDependency',
      'removeDependency',
      'addSourceAttachment',
    ]);
    const archiveCalls = calls.methods.filter((entry) => entry.method === 'archive');
    expect(archiveCalls[0]?.args[2]).toBe(true);
    expect(archiveCalls[1]?.args[2]).toBe(false);
    expect(archiveCalls[2]?.args[2]).toBe(false);
    expect(calls.methods.find((entry) => entry.method === 'addDependency')?.args[3]).toBe('blocks');
    expect(
      calls.methods.find((entry) => entry.method === 'removeDependency')?.args.slice(1),
    ).toEqual(['i-1', 'i-2']);
  });
});
