import { describe, expect, test } from 'bun:test';
import { ctx, FakeAutomations, toolsOf } from './tools-test-fixtures.ts';

describe('automations workflow targets', () => {
  test('create supports a workflow target with optional version and args', async () => {
    const port = new FakeAutomations();
    const create = toolsOf(port).get('automation_create');
    const result = (await create?.execute(
      {
        addonId: 'acme.one',
        kind: 'one.feed',
        label: 'Nightly workflow',
        targetKind: 'workflow',
        workflowId: 'wf-1',
        workflowVersion: 'ver-1',
        args: { repo: '{{payload.repo}}' },
        config: { cron: '0 2 * * *' },
      },
      ctx,
    )) as { delivery: { kind: string } };
    expect(port.created[0]?.target).toEqual({
      kind: 'workflow',
      workflowId: 'wf-1',
      workflowVersion: 'ver-1',
      args: { repo: '{{payload.repo}}' },
    });
    expect(result.delivery.kind).toBe('workflow');
  });

  test('workflow target rejects missing workflowId and conflicting target fields', async () => {
    const port = new FakeAutomations();
    const create = toolsOf(port).get('automation_create');
    const missing = (await create?.execute({ label: 'Broken', targetKind: 'workflow' }, ctx)) as {
      error?: string;
    };
    expect(missing.error).toContain('workflowId');
    const conflict = (await create?.execute(
      { label: 'Broken', targetKind: 'workflow', workflowId: 'wf-1', threadId: 'thread-2' },
      ctx,
    )) as { error?: string };
    expect(conflict.error).toContain('omit threadId');
    const foreign = (await create?.execute(
      { label: 'Broken', targetKind: 'current', workflowId: 'wf-1' },
      ctx,
    )) as { error?: string };
    expect(foreign.error).toContain('belong to targetKind "workflow"');
    expect(port.created).toHaveLength(0);
  });

  test('update with targetKind workflow replaces the target wholesale', async () => {
    const port = new FakeAutomations();
    const update = toolsOf(port).get('automation_update');
    await update?.execute(
      {
        instanceId: 'ti-1',
        targetKind: 'workflow',
        workflowId: 'wf-1',
        args: { issue: '{{payload.issueId}}' },
      },
      ctx,
    );
    expect(port.updated[0]).toMatchObject({
      target: { kind: 'workflow', workflowId: 'wf-1', args: { issue: '{{payload.issueId}}' } },
      replaceTarget: true,
    });
  });
});
