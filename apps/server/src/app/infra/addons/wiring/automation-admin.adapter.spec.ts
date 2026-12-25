import { afterEach, describe, expect, test } from 'bun:test';
import {
  bareId,
  buildHarness,
  CRON_ADDON,
  CRON_KIND,
  cleanupHarnessDb,
  ORG,
  runTool,
  WEBHOOK_ADDON,
  WEBHOOK_KIND,
} from './automation-admin.adapter.harness.fixture.ts';

afterEach(async () => {
  await cleanupHarnessDb();
});

describe('automation trigger instance ids', () => {
  test('webhook and cron instances are addressable by the list id and by the bare id', async () => {
    const { repo, calls, tools } = buildHarness();

    const webhook = (await runTool(tools, 'automation_create', {
      addonId: WEBHOOK_ADDON,
      kind: WEBHOOK_KIND,
      label: 'Hook',
      targetKind: 'current',
      config: {},
    })) as { instance: { instanceId: string } };
    const webhookId = webhook.instance.instanceId;
    expect(webhookId).toBe(`${ORG}/${bareId(webhookId)}`);

    const list = (await runTool(tools, 'automation_list', {})) as {
      items: Array<{ instanceId: string; addonId: string }>;
    };
    const listed = list.items.find((item) => item.instanceId === webhookId);
    expect(listed?.addonId).toBe(WEBHOOK_ADDON);

    const got = (await runTool(tools, 'automation_get', {
      instanceId: webhookId,
    })) as { instance: { instanceId: string } };
    expect(got.instance.instanceId).toBe(webhookId);
    const gotBare = (await runTool(tools, 'automation_get', {
      instanceId: bareId(webhookId),
    })) as { instance: { instanceId: string } };
    expect(gotBare.instance.instanceId).toBe(webhookId);

    calls.calls.length = 0;
    await runTool(tools, 'automation_action', {
      instanceId: webhookId,
      action: 'status',
    });
    await runTool(tools, 'automation_action', {
      instanceId: bareId(webhookId),
      action: 'test',
      input: { body: '{"text":"probe"}' },
    });
    expect(calls.calls).toEqual([
      `trigger.action:${webhookId}:status`,
      `trigger.action:${webhookId}:test`,
    ]);

    await runTool(tools, 'automation_lifecycle', {
      action: 'set_enabled',
      instanceId: webhookId,
      enabled: false,
    });
    expect((await repo.find(ORG, webhookId))?.enabled).toBe(false);
    await runTool(tools, 'automation_lifecycle', {
      action: 'set_enabled',
      instanceId: bareId(webhookId),
      enabled: true,
    });
    expect((await repo.find(ORG, webhookId))?.enabled).toBe(true);
    const cron = (await runTool(tools, 'automation_create', {
      addonId: CRON_ADDON,
      kind: CRON_KIND,
      label: 'Cron',
      targetKind: 'current',
      config: { cron: '*/5 * * * *' },
    })) as { instance: { instanceId: string } };
    const cronId = cron.instance.instanceId;
    const cronGot = (await runTool(tools, 'automation_get', {
      instanceId: cronId,
    })) as { instance: { instanceId: string } };
    expect(cronGot.instance.instanceId).toBe(cronId);
    const cronAction = (await runTool(tools, 'automation_action', {
      instanceId: bareId(cronId),
      action: 'check_cron',
      input: { cron: '*/5 * * * *' },
    })) as { action: string };
    expect(cronAction.action).toBe('check_cron');
    await runTool(tools, 'automation_lifecycle', {
      action: 'set_enabled',
      instanceId: bareId(cronId),
      enabled: false,
    });
    expect((await repo.find(ORG, cronId))?.enabled).toBe(false);
  });
});

describe('automation workflow targets', () => {
  const WORKFLOW_ID = '66666666-6666-4666-8666-666666666666';
  const WORKFLOW_VERSION = '77777777-7777-4777-8777-777777777777';

  test('workflow target is validated, stored and read back with targetKind workflow', async () => {
    const { repo, tools, workflow } = buildHarness();
    const created = (await runTool(tools, 'automation_create', {
      addonId: CRON_ADDON,
      kind: CRON_KIND,
      label: 'Nightly workflow',
      targetKind: 'workflow',
      workflowId: WORKFLOW_ID,
      workflowVersion: WORKFLOW_VERSION,
      args: { repo: '{{payload.repo}}' },
      config: { cron: '0 2 * * *' },
    })) as {
      instance: { instanceId: string; targetKind: string; target: Record<string, unknown> };
      delivery: { kind: string; workflowId?: string; workflowVersion?: string };
    };
    expect(workflow.asserts).toEqual([
      { orgId: ORG, workflowId: WORKFLOW_ID, workflowVersion: WORKFLOW_VERSION },
    ]);
    expect(created.instance.targetKind).toBe('workflow');
    expect(created.instance.target).toEqual({
      kind: 'workflow',
      workflowId: WORKFLOW_ID,
      workflowVersion: WORKFLOW_VERSION,
      args: { repo: '{{payload.repo}}' },
    });
    expect(created.delivery).toMatchObject({
      kind: 'workflow',
      workflowId: WORKFLOW_ID,
      workflowVersion: WORKFLOW_VERSION,
    });
    const stored = await repo.find(ORG, created.instance.instanceId);
    expect(stored).not.toBeNull();
    const got = (await runTool(tools, 'automation_get', {
      instanceId: created.instance.instanceId,
    })) as { instance: { targetKind: string; target: Record<string, unknown> } };
    expect(got.instance.targetKind).toBe('workflow');
    expect(got.instance.target).toMatchObject({
      workflowId: WORKFLOW_ID,
      workflowVersion: WORKFLOW_VERSION,
    });
  });

  test('workflow target retargets through automation_update', async () => {
    const { tools, workflow } = buildHarness();
    const created = (await runTool(tools, 'automation_create', {
      addonId: CRON_ADDON,
      kind: CRON_KIND,
      label: 'Nightly workflow',
      targetKind: 'workflow',
      workflowId: WORKFLOW_ID,
      config: { cron: '0 2 * * *' },
    })) as { instance: { instanceId: string } };
    await runTool(tools, 'automation_update', {
      instanceId: created.instance.instanceId,
      targetKind: 'workflow',
      workflowId: WORKFLOW_ID,
      workflowVersion: WORKFLOW_VERSION,
      args: { issue: '{{payload.issueId}}' },
    });
    const got = (await runTool(tools, 'automation_get', {
      instanceId: created.instance.instanceId,
    })) as { instance: { targetKind: string; target: Record<string, unknown> } };
    expect(got.instance.targetKind).toBe('workflow');
    expect(got.instance.target).toEqual({
      kind: 'workflow',
      workflowId: WORKFLOW_ID,
      workflowVersion: WORKFLOW_VERSION,
      args: { issue: '{{payload.issueId}}' },
    });
    expect(workflow.asserts).toHaveLength(2);
  });
});
