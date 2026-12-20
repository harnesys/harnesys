import { describe, expect, test } from 'bun:test';
import {
  resolveWorkflowInputs,
  WorkflowTriggerTargetSchema,
  workflowTriggerIdempotencyKey,
  workflowTriggerOriginOf,
  workflowTriggerOriginRef,
} from './workflow-target.ts';
import { TriggerTargetUnionSchema } from './trigger-target.schema.ts';

const WORKFLOW_ID = '11111111-1111-4111-8111-111111111111';
const VERSION_ID = '22222222-2222-4222-8222-222222222222';

const CONTEXT = {
  addonId: 'harnesys.scheduler',
  triggerId: 'scheduler.cron',
  instanceId: 'inst-1',
  label: 'Nightly audit',
  runKey: 'rk-1',
  firedAt: '2026-12-20T00:00:00.000Z',
  title: 'Nightly',
  text: 'Run audit',
  fields: [{ label: 'Schedule', value: '0 2 * * *' }],
  payload: { repo: 'acme/api', files: [{ path: 'a.ts' }, { path: 'b.ts' }], count: 2 },
};

describe('WorkflowTriggerTargetSchema', () => {
  test('parses a workflow target through the trigger target union', () => {
    const parsed = TriggerTargetUnionSchema.safeParse({
      kind: 'workflow',
      workflowId: WORKFLOW_ID,
      workflowVersion: VERSION_ID,
      args: { repo: 'acme/api', depth: 2 },
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toMatchObject({
        kind: 'workflow',
        workflowId: WORKFLOW_ID,
        workflowVersion: VERSION_ID,
        args: { repo: 'acme/api', depth: 2 },
      });
    }
  });

  test('workflowVersion and args are optional', () => {
    expect(WorkflowTriggerTargetSchema.safeParse({ kind: 'workflow', workflowId: WORKFLOW_ID }).success).toBe(
      true,
    );
  });

  test('rejects non-uuid workflow and version ids and non-object args', () => {
    expect(
      WorkflowTriggerTargetSchema.safeParse({ kind: 'workflow', workflowId: 'wf-1' }).success,
    ).toBe(false);
    expect(
      WorkflowTriggerTargetSchema.safeParse({
        kind: 'workflow',
        workflowId: WORKFLOW_ID,
        workflowVersion: 'v2',
      }).success,
    ).toBe(false);
    expect(
      WorkflowTriggerTargetSchema.safeParse({
        kind: 'workflow',
        workflowId: WORKFLOW_ID,
        args: ['a'],
      }).success,
    ).toBe(false);
  });

  test('rejects scripts on a workflow target', () => {
    const parsed = WorkflowTriggerTargetSchema.safeParse({
      kind: 'workflow',
      workflowId: WORKFLOW_ID,
      scripts: { acknowledged: true, pre: { script: { command: 'echo hi' } } },
    });
    expect(parsed.success).toBe(false);
  });
});

describe('workflow trigger origins', () => {
  test('maps scheduler, webhook and other triggers', () => {
    expect(workflowTriggerOriginOf('harnesys.scheduler', 'scheduler.cron')).toBe('schedule');
    expect(workflowTriggerOriginOf('acme.custom', 'scheduler.cron')).toBe('schedule');
    expect(workflowTriggerOriginOf('harnesys.webhook', 'webhook.http')).toBe('webhook');
    expect(workflowTriggerOriginOf('platform', 'subscription')).toBe('event');
    expect(workflowTriggerOriginOf('acme.tool', 'feed')).toBe('event');
  });

  test('builds an origin ref with schedule and webhook ids', () => {
    expect(
      workflowTriggerOriginRef({
        addonId: 'harnesys.scheduler',
        triggerId: 'scheduler.cron',
        instanceId: 'inst-1',
        runKey: 'rk-1',
        origin: 'schedule',
      }),
    ).toEqual({
      triggerKind: 'harnesys.scheduler.scheduler.cron',
      fireId: 'inst-1:rk-1',
      scheduleId: 'inst-1',
    });
    expect(
      workflowTriggerOriginRef({
        addonId: 'platform',
        triggerId: 'subscription',
        instanceId: 'inst-2',
        runKey: 'rk-2',
        origin: 'event',
      }),
    ).toEqual({
      triggerKind: 'platform.subscription',
      fireId: 'inst-2:rk-2',
    });
  });
});

describe('workflow trigger inputs mapping', () => {
  test('maps literals, full templates and embedded templates', () => {
    expect(
      resolveWorkflowInputs(
        {
          repo: '{{payload.repo}}',
          file: '{{ payload.files.0.path }}',
          count: '{{payload.count}}',
          literal: 7,
          enabled: true,
          summary: 'Run {{title}} for {{payload.repo}} ({{payload.count}})',
          fieldText: '{{fields.0.value}}',
          nested: { branch: '{{payload.missing}}', keep: 'static' },
          list: ['{{payload.repo}}', 2],
          missing: '{{payload.nope}}',
        },
        CONTEXT,
      ),
    ).toEqual({
      repo: 'acme/api',
      file: 'a.ts',
      count: 2,
      literal: 7,
      enabled: true,
      summary: 'Run Nightly for acme/api (2)',
      fieldText: '0 2 * * *',
      nested: { keep: 'static' },
      list: ['acme/api', 2],
    });
  });

  test('defaults to empty inputs when args are omitted', () => {
    expect(resolveWorkflowInputs(undefined, CONTEXT)).toEqual({});
  });

  test('resolves the raw payload and metadata tokens', () => {
    expect(
      resolveWorkflowInputs(
        {
          body: '{{payload}}',
          text: '{{text}}',
          runKey: '{{runKey}}',
          triggerId: '{{triggerId}}',
        },
        CONTEXT,
      ),
    ).toEqual({
      body: CONTEXT.payload,
      text: 'Run audit',
      runKey: 'rk-1',
      triggerId: 'scheduler.cron',
    });
  });
});

describe('workflow trigger idempotency key', () => {
  test('is deterministic per fire and bounded to the contract length', () => {
    expect(workflowTriggerIdempotencyKey('inst-1', 'rk-1')).toBe('trigger-fire:inst-1:rk-1');
    const long = workflowTriggerIdempotencyKey('inst-1', 'x'.repeat(400));
    expect(long.length).toBeLessThanOrEqual(200);
    expect(long).toBe(workflowTriggerIdempotencyKey('inst-1', 'x'.repeat(400)));
    expect(long).toStartWith('trigger-fire:');
  });
});
