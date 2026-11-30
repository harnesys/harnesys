import { describe, expect, test } from 'bun:test';
import { emptyModelFields, fieldsDraft, isDecisionKind, modelFieldsSchema } from './model-fields';

describe('modelFieldsSchema pricing', () => {
  test('decision accepts an input price without an output price', () => {
    const result = modelFieldsSchema.safeParse({
      ...emptyModelFields('decision'),
      input: '0.000002',
    });
    expect(result.success).toBe(true);
  });

  test('decision accepts an empty price set', () => {
    expect(modelFieldsSchema.safeParse(emptyModelFields('decision')).success).toBe(true);
  });

  test('decision rejects an output price without an input price', () => {
    const result = modelFieldsSchema.safeParse({
      ...emptyModelFields('decision'),
      output: '0.000008',
    });
    if (result.success) {
      throw new Error('expected validation to fail');
    }
    expect(result.error.issues.map((issue) => issue.path)).toContainEqual(['input']);
  });

  test('chat rejects an input price without an output price', () => {
    const result = modelFieldsSchema.safeParse({ ...emptyModelFields('chat'), input: '0.000002' });
    if (result.success) {
      throw new Error('expected validation to fail');
    }
    expect(result.error.issues.map((issue) => issue.path)).toContainEqual(['output']);
  });

  test('chat rejects an output price without an input price', () => {
    const result = modelFieldsSchema.safeParse({ ...emptyModelFields('chat'), output: '0.000008' });
    if (result.success) {
      throw new Error('expected validation to fail');
    }
    expect(result.error.issues.map((issue) => issue.path)).toContainEqual(['input']);
  });
});

describe('isDecisionKind', () => {
  test('matches only the decision kind', () => {
    expect(isDecisionKind('decision')).toBe(true);
    expect(isDecisionKind('chat')).toBe(false);
    expect(isDecisionKind(undefined)).toBe(false);
  });
});

describe('fieldsDraft for decision models', () => {
  test('keeps the decision kind and drops chat output modalities', () => {
    const values = modelFieldsSchema.parse({
      ...emptyModelFields('decision'),
      modalities: { input: ['text', 'image'], output: ['text'] },
      input: '0.000002',
    });
    const draft = fieldsDraft(values);
    expect(draft.architecture?.output_modalities).toBeUndefined();
    expect(draft.architecture?.input_modalities).toEqual(['text', 'image']);
    expect(draft.pricing?.prompt).toBe('0.000002');
  });
});
