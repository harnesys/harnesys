import { describe, expect, test } from 'bun:test';
import {
  buildWorkflowFire,
  fire,
  WORKFLOW_ID,
  WORKFLOW_VERSION,
} from './fire-trigger.use-case.fixtures.ts';

describe('FireTriggerUseCase workflow targets', () => {
  test('starts a workflow with mapped inputs, origin and idempotency key', async () => {
    const { useCase, workflow, dispatch } = buildWorkflowFire({
      addonId: 'harnesys.scheduler',
      triggerId: 'scheduler.cron',
      target: {
        kind: 'workflow',
        workflowId: WORKFLOW_ID,
        workflowVersion: WORKFLOW_VERSION,
        args: {
          repo: '{{payload.repo}}',
          summary: '{{title}}: {{text}}',
          literal: 3,
        },
      },
    });
    const result = await useCase.execute({
      orgId: 'org1',
      addonId: 'harnesys.scheduler',
      instanceId: 'inst1',
      runKey: 'rk-1',
      title: 'Nightly',
      text: 'Audit the repo',
      fields: [{ label: 'Schedule', value: '0 2 * * *' }],
      payload: { repo: 'acme/api' },
    });
    expect(result).toEqual({ outcome: 'fired', runId: 'run-wf-1' });
    expect(dispatch.calls).toHaveLength(0);
    expect(workflow.starts).toHaveLength(1);
    const started = workflow.starts[0];
    expect(started).toMatchObject({
      orgId: 'org1',
      workflowId: WORKFLOW_ID,
      workflowVersion: WORKFLOW_VERSION,
      inputs: { repo: 'acme/api', summary: 'Nightly: Audit the repo', literal: 3 },
      origin: 'schedule',
      originRef: {
        triggerKind: 'harnesys.scheduler.scheduler.cron',
        fireId: 'inst1:rk-1',
        scheduleId: 'inst1',
      },
      idempotencyKey: 'trigger-fire:inst1:rk-1',
      actorUserId: 'user-1',
      trigger: {
        addonId: 'harnesys.scheduler',
        triggerId: 'scheduler.cron',
        instanceId: 'inst1',
        label: 'scheduler.cron',
        runKey: 'rk-1',
        title: 'Nightly',
        text: 'Audit the repo',
        fields: [{ label: 'Schedule', value: '0 2 * * *' }],
        payload: { repo: 'acme/api' },
      },
    });
    expect(started?.trigger.firedAt).toBeString();
  });

  test('deduplicates workflow fires by runKey before starting a run', async () => {
    const { useCase, workflow } = buildWorkflowFire({
      addonId: 'harnesys.webhook',
      triggerId: 'webhook.http',
      target: { kind: 'workflow', workflowId: WORKFLOW_ID },
    });
    const runFire = () =>
      useCase.execute({
        orgId: 'org1',
        addonId: 'harnesys.webhook',
        instanceId: 'inst1',
        runKey: 'rk-1',
        payload: { event: 'push' },
      });
    expect((await runFire()).outcome).toBe('fired');
    expect((await runFire()).outcome).toBe('suppressed');
    expect(workflow.starts).toHaveLength(1);
    expect(workflow.starts[0]?.origin).toBe('webhook');
    expect(workflow.starts[0]?.inputs).toEqual({});
  });

  test('uses event origin for platform subscriptions without a thread', async () => {
    const { useCase, workflow } = buildWorkflowFire({
      addonId: 'platform',
      triggerId: 'subscription',
      target: { kind: 'workflow', workflowId: WORKFLOW_ID, args: { issue: '{{payload.issueId}}' } },
    });
    const result = await useCase.execute({
      orgId: 'org1',
      addonId: 'platform',
      instanceId: 'inst1',
      runKey: 'rk-1',
      payload: { issueId: 'issue-1' },
    });
    expect(result.outcome).toBe('fired');
    expect(workflow.starts[0]?.origin).toBe('event');
    expect(workflow.starts[0]?.originRef).toEqual({
      triggerKind: 'platform.subscription',
      fireId: 'inst1:rk-1',
    });
    expect(workflow.starts[0]?.inputs).toEqual({ issue: 'issue-1' });
  });

  test('suppresses a malformed stored workflow target without starting a run', async () => {
    const { useCase, workflow } = buildWorkflowFire({
      addonId: 'acme.tool',
      triggerId: 'feed',
      target: { kind: 'workflow', workflowId: 'not-a-uuid' },
    });
    expect((await fire(useCase, 'k1')).outcome).toBe('suppressed');
    expect(workflow.starts).toHaveLength(0);
  });
});
