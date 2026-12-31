import { describe, expect, test } from 'bun:test';
import {
  humanTaskDeadlineLabel,
  humanTaskMatchesStep,
  humanTaskRespondBody,
  humanTaskStatusVisual,
  initialHumanTaskValues,
  pendingHumanTasks,
  validateHumanTaskDraft,
} from './run-human';
import { makeStep, makeTask, STEP_ID } from './run-test-fixtures';

describe('human task forms', () => {
  test('validates and builds approval responses', () => {
    const task = makeTask({ kind: 'approval' });
    expect(validateHumanTaskDraft(task, {}).ok).toBe(false);
    const approved = validateHumanTaskDraft(task, { decision: 'approved', note: '  looks good  ' });
    expect(approved).toEqual({
      ok: true,
      response: { kind: 'approval', decision: 'approved', note: 'looks good' },
    });
    const denied = validateHumanTaskDraft(task, { decision: 'denied' });
    expect(denied).toEqual({ ok: true, response: { kind: 'approval', decision: 'denied' } });
    expect(validateHumanTaskDraft(task, { decision: 'denied', note: 'x'.repeat(2001) }).ok).toBe(
      false,
    );
  });

  test('validates form values against the task JSON Schema', () => {
    const task = makeTask({
      kind: 'form',
      schema: {
        type: 'object',
        required: ['name'],
        properties: {
          name: { type: 'string', minLength: 2 },
          count: { type: 'integer', minimum: 1, default: 3 },
        },
        additionalProperties: false,
      },
    });
    expect(initialHumanTaskValues(task)).toEqual({ count: 3 });
    const missing = validateHumanTaskDraft(task, { values: {} });
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.errors?.name).toBeDefined();
    }
    const valid = validateHumanTaskDraft(task, { values: { name: 'ok', count: 2 } });
    expect(valid).toEqual({
      ok: true,
      response: { kind: 'form', values: { name: 'ok', count: 2 } },
    });
    const invalid = validateHumanTaskDraft(task, { values: { name: 'ok', count: 0 } });
    expect(invalid.ok).toBe(false);
  });

  test('validates question answers and non-pending tasks', () => {
    const task = makeTask({
      kind: 'question',
      payload: { title: 'Continue?', options: ['yes', 'no'], allowAttachments: false },
    });
    expect(validateHumanTaskDraft(task, { answer: '   ' }).ok).toBe(false);
    expect(validateHumanTaskDraft(task, { answer: 'yes' })).toEqual({
      ok: true,
      response: { kind: 'question', answer: 'yes' },
    });
    const answered = makeTask({ status: 'answered' });
    expect(validateHumanTaskDraft(answered, { decision: 'approved' }).ok).toBe(false);
  });

  test('matches tasks to steps and builds respond bodies', () => {
    const step = makeStep();
    const task = makeTask();
    expect(humanTaskMatchesStep(task, step)).toBe(true);
    expect(humanTaskMatchesStep(task, makeStep({ id: STEP_ID, pathKey: 'root/agent:other' }))).toBe(
      true,
    );
    expect(humanTaskMatchesStep(makeTask({ pathKey: 'root/agent:other', stepId: 'x' }), step)).toBe(
      false,
    );
    expect(pendingHumanTasks([task, makeTask({ id: 'x', status: 'answered' })])).toHaveLength(1);
    expect(humanTaskRespondBody({ kind: 'approval', decision: 'approved' })).toEqual({
      response: { kind: 'approval', decision: 'approved' },
    });
    expect(humanTaskRespondBody({ kind: 'approval', decision: 'approved' }, ' idem-1 ')).toEqual({
      response: { kind: 'approval', decision: 'approved' },
      idempotencyKey: 'idem-1',
    });
    expect(humanTaskStatusVisual('pending').label).toBe('Waiting for input');
    expect(humanTaskStatusVisual('answered').tone).toBe('ok');
  });

  test('formats deadlines in the org timezone', () => {
    expect(humanTaskDeadlineLabel(null, 'UTC')).toBeNull();
    expect(humanTaskDeadlineLabel('2026-01-01T12:00:00.000Z', 'UTC')).toBe('Jan 1 at 12:00 PM');
    expect(humanTaskDeadlineLabel('2026-01-01T12:00:00.000Z', 'America/New_York')).toBe(
      'Jan 1 at 7:00 AM',
    );
  });
});
