import { describe, expect, test } from 'bun:test';
import {
  appendJsonSchemaPath,
  enumOptionKey,
  enumOptionLabel,
  errorsFromJsonSchemaIssues,
  formatJsonText,
  hasJsonSchemaErrors,
  initialWorkflowInputs,
  jsonSchemaErrorMessages,
  jsonSchemaFieldId,
  jsonSchemaPathKey,
} from './json-schema-form-model';

describe('json schema form model', () => {
  test('formats and appends schema paths', () => {
    expect(jsonSchemaPathKey([])).toBe('');
    expect(jsonSchemaPathKey(['name'])).toBe('name');
    expect(jsonSchemaPathKey(['items', 0, 'title'])).toBe('items[0].title');
    expect(jsonSchemaPathKey([0, 'a'])).toBe('[0].a');
    expect(appendJsonSchemaPath(['a'], 1)).toEqual(['a', 1]);
    expect(appendJsonSchemaPath(['a'], 1)).not.toBe(appendJsonSchemaPath(['a'], 1));
  });

  test('groups issues into deduplicated error messages', () => {
    const errors = errorsFromJsonSchemaIssues([
      { path: [], message: 'Value is required' },
      { path: ['items', 0], message: 'Must be a string' },
      { path: ['items', 0], message: 'Must be a string' },
      { path: ['items', 0], message: 'Too short' },
    ]);
    expect(errors['']).toEqual(['Value is required']);
    expect(errors['items[0]']).toEqual(['Must be a string', 'Too short']);
    expect(hasJsonSchemaErrors(errors)).toBe(true);
    expect(hasJsonSchemaErrors({})).toBe(false);
    expect(jsonSchemaErrorMessages(errors, ['items', 0])).toEqual([
      'Must be a string',
      'Too short',
    ]);
    expect(jsonSchemaErrorMessages(errors, ['missing'])).toEqual([]);
    expect(jsonSchemaErrorMessages(undefined, ['a'])).toEqual([]);
  });

  test('builds initial workflow inputs with existing overrides', () => {
    const schema = {
      type: 'object',
      properties: {
        name: { type: 'string', default: 'Ada' },
        count: { type: 'integer' },
        flag: { type: 'boolean' },
      },
    };
    expect(initialWorkflowInputs(schema)).toEqual({ name: 'Ada', flag: false });
    expect(initialWorkflowInputs(schema, { count: 4 })).toEqual({
      name: 'Ada',
      flag: false,
      count: 4,
    });
    expect(initialWorkflowInputs({})).toEqual({});
    expect(initialWorkflowInputs({ type: 'string' })).toEqual({});
  });

  test('formats JSON text and builds safe field ids', () => {
    expect(formatJsonText(undefined)).toBe('');
    expect(formatJsonText({ a: 1 })).toBe('{\n  "a": 1\n}');
    expect(jsonSchemaFieldId('wf', [])).toBe('wf-root');
    expect(jsonSchemaFieldId('wf', ['items', 0, 'name'])).toBe('wf-items-0-name');
    expect(jsonSchemaFieldId('wf', ['a.b'])).toBe('wf-a-b');
  });

  test('enum keys distinguish types and labels are readable', () => {
    expect(enumOptionKey('1')).toBe('s:1');
    expect(enumOptionKey(1)).toBe('n:1');
    expect(enumOptionKey(true)).toBe('b:true');
    expect(enumOptionKey(null)).toBe('null');
    expect(enumOptionLabel('1')).toBe('1');
    expect(enumOptionLabel(1)).toBe('1');
    expect(enumOptionLabel(false)).toBe('false');
    expect(enumOptionLabel(null)).toBe('null');
  });
});
