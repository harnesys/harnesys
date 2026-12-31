import { describe, expect, test } from 'bun:test';
import { workflowVersionAvailability } from '../model/workflow-target';
import {
  initialDraft,
  parseWorkflowArgs,
  supportsNotifyTarget,
  targetOf,
  triggerCanSave,
  workflowBodyOf,
  workflowDraftError,
} from './addon-trigger-draft';
import { triggerLimitsSummary } from './trigger-limits-summary';

const WORKFLOW_ID = '11111111-1111-4111-8111-111111111111';
const VERSION_ID = '22222222-2222-4222-8222-222222222222';

const DESCRIPTOR = {
  kind: 'scheduler.cron',
  title: { default: 'Schedule' },
  configFields: [],
} as never;

describe('trigger limits summary', () => {
  test('describes per-day, throttle and burst limits', () => {
    expect(triggerLimitsSummary({ perDay: 200, throttleSec: 5, maxBurst: 2 })).toEqual([
      'at most 200 fires per 24 hours',
      'minimum 5s between fires',
      'at most 2 fires per second',
    ]);
    expect(triggerLimitsSummary({ perDay: 1, maxBurst: 1 })).toEqual([
      'at most 1 fire per 24 hours',
      'at most 1 fire per second',
    ]);
    expect(triggerLimitsSummary({ throttleSec: 0 })).toEqual([]);
  });
});

describe('trigger target capabilities', () => {
  test('notification targets are offered for addon triggers, not only platform subscriptions', () => {
    expect(supportsNotifyTarget({ standard: {} })).toBe(true);
    expect(supportsNotifyTarget({})).toBe(true);
    expect(supportsNotifyTarget({ standard: { target: { disabled: true } } })).toBe(false);
  });
});

describe('workflow target draft', () => {
  test('parses a stored workflow target into the draft fields', () => {
    expect(
      targetOf({
        kind: 'workflow',
        workflowId: WORKFLOW_ID,
        workflowVersion: VERSION_ID,
        args: { repo: 'acme/api', depth: 2 },
      }),
    ).toEqual({
      kind: 'workflow',
      workflowId: WORKFLOW_ID,
      workflowVersion: VERSION_ID,
      workflowArgs: JSON.stringify({ repo: 'acme/api', depth: 2 }, null, 2),
    });
  });

  test('initialDraft seeds workflow fields and target kind', () => {
    const draft = initialDraft({
      descriptor: DESCRIPTOR,
      automation: null,
      instance: null,
      agents: [],
      target: {
        kind: 'workflow',
        workflowId: WORKFLOW_ID,
        workflowVersion: VERSION_ID,
        workflowArgs: '{"repo":"acme/api"}',
      },
    });
    expect(draft.targetKind).toBe('workflow');
    expect(draft.workflowId).toBe(WORKFLOW_ID);
    expect(draft.workflowVersion).toBe(VERSION_ID);
    expect(draft.workflowArgs).toBe('{"repo":"acme/api"}');
  });

  test('parseWorkflowArgs accepts empty input, objects, and rejects invalid JSON', () => {
    expect(parseWorkflowArgs('  ')).toEqual({ args: {}, error: null });
    expect(parseWorkflowArgs('{"repo":"acme/api"}')).toEqual({
      args: { repo: 'acme/api' },
      error: null,
    });
    expect(parseWorkflowArgs('[1]').error).toContain('JSON object');
    expect(parseWorkflowArgs('{').error).toContain('valid JSON');
  });

  test('workflowDraftError requires a workflow and valid arguments', () => {
    expect(workflowDraftError({ workflowId: '', workflowArgs: '' })).toContain('Choose a workflow');
    expect(workflowDraftError({ workflowId: WORKFLOW_ID, workflowArgs: '{' })).toContain(
      'valid JSON',
    );
    expect(workflowDraftError({ workflowId: WORKFLOW_ID, workflowArgs: '{"a":1}' })).toBeNull();
  });

  test('workflowVersionAvailability requires a loaded published version', () => {
    const versions = [
      { id: VERSION_ID, status: 'published' as const },
      { id: '33333333-3333-4333-8333-333333333333', status: 'draft' as const },
    ];
    expect(workflowVersionAvailability(versions, '', true)).toBe('active');
    expect(workflowVersionAvailability(versions, VERSION_ID, true)).toBe('published');
    expect(workflowVersionAvailability(versions, VERSION_ID, false)).toBe('pending');
    expect(
      workflowVersionAvailability(versions, '33333333-3333-4333-8333-333333333333', true),
    ).toBe('unavailable');
    expect(workflowVersionAvailability(versions, 'missing-version', true)).toBe('unavailable');
  });

  test('triggerCanSave checks workflow readiness instead of agent/scripts', () => {
    const draft = initialDraft({
      descriptor: DESCRIPTOR,
      automation: null,
      instance: null,
      agents: [],
      target: { kind: 'workflow', workflowId: WORKFLOW_ID, workflowArgs: '{"a":1}' },
    });
    const base = {
      draft: { ...draft, label: 'Nightly' },
      notify: false,
      missingConnection: false,
      instructionsMissing: false,
      scriptsError: 'scripts validation should not block workflow targets',
      workflowError: null,
      validation: {},
      notifyReady: false,
    };
    expect(triggerCanSave(base)).toBe(true);
    expect(triggerCanSave({ ...base, workflowError: 'Choose a workflow to run.' })).toBe(false);
    expect(
      triggerCanSave({
        ...base,
        draft: { ...base.draft, label: '' },
      }),
    ).toBe(false);
  });

  test('workflowBodyOf builds the workflow target with optional version and args', () => {
    const draft = initialDraft({
      descriptor: DESCRIPTOR,
      automation: null,
      instance: null,
      agents: [],
      target: { kind: 'workflow', workflowId: WORKFLOW_ID },
    });
    const body = workflowBodyOf('scheduler.cron', {
      ...draft,
      label: ' Nightly ',
      workflowVersion: VERSION_ID,
      workflowArgs: '{"repo":"acme/api"}',
    });
    expect(body).toEqual({
      triggerId: 'scheduler.cron',
      label: 'Nightly',
      config: {},
      instructions: '',
      target: {
        kind: 'workflow',
        workflowId: WORKFLOW_ID,
        workflowVersion: VERSION_ID,
        args: { repo: 'acme/api' },
      },
      enabled: true,
      once: false,
    });
  });

  test('workflowBodyOf omits empty version and args and rejects invalid drafts', () => {
    const draft = initialDraft({
      descriptor: DESCRIPTOR,
      automation: null,
      instance: null,
      agents: [],
      target: { kind: 'workflow', workflowId: WORKFLOW_ID },
    });
    expect(workflowBodyOf('scheduler.cron', { ...draft, workflowArgs: '' }).target).toEqual({
      kind: 'workflow',
      workflowId: WORKFLOW_ID,
    });
    expect(() => workflowBodyOf('scheduler.cron', { ...draft, workflowId: '' })).toThrow(
      'Choose a workflow',
    );
    expect(() => workflowBodyOf('scheduler.cron', { ...draft, workflowArgs: '[' })).toThrow(
      'valid JSON',
    );
  });
});
