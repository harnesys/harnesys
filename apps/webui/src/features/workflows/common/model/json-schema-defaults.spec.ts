import { describe, expect, test } from 'bun:test';
import {
  cloneJsonValue,
  coerceJsonSchema,
  defaultValueForSchema,
  initialJsonSchemaValue,
  mergeInitialFormValue,
} from './json-schema-defaults';

describe('json schema defaults', () => {
  test('clones nested JSON values', () => {
    const source = { a: [1, { b: true }], c: null };
    const copy = cloneJsonValue(source);
    expect(copy).toEqual(source);
    expect(copy).not.toBe(source);
    expect(copy.a).not.toBe(source.a);
    expect(cloneJsonValue('text')).toBe('text');
    expect(cloneJsonValue(42)).toBe(42);
  });

  test('uses explicit default and const before type fallbacks', () => {
    expect(defaultValueForSchema({ type: 'string', default: 'hello' })).toBe('hello');
    expect(defaultValueForSchema({ const: 7 })).toBe(7);
    expect(defaultValueForSchema({ type: 'string' })).toBeUndefined();
    expect(
      defaultValueForSchema({
        $defs: { s: { type: 'string', default: 'x' } },
        $ref: '#/$defs/s',
      }),
    ).toBe('x');
    const cloned = defaultValueForSchema({ default: { nested: [1] } }) as { nested: number[] };
    cloned.nested.push(2);
    expect(defaultValueForSchema({ default: { nested: [1] } })).toEqual({ nested: [1] });
  });

  test('builds form-friendly object values with nested defaults', () => {
    const schema = {
      type: 'object',
      required: ['name'],
      properties: {
        name: { type: 'string' },
        count: { type: 'integer', default: 3 },
        enabled: { type: 'boolean' },
        tags: { type: 'array', items: { type: 'string' } },
        nested: {
          type: 'object',
          properties: {
            mode: { enum: ['a', 'b'], default: 'b' },
            retry: { type: 'boolean' },
          },
        },
        choice: { enum: ['x', 'y'] },
      },
    };
    expect(initialJsonSchemaValue(schema)).toEqual({
      count: 3,
      enabled: false,
      tags: [],
      nested: { mode: 'b', retry: false },
    });
  });

  test('resolves refs and handles boolean schemas', () => {
    const schema = {
      $defs: { count: { type: 'integer', default: 2 } },
      type: 'object',
      properties: { count: { $ref: '#/$defs/count' }, any: true, never: false },
    };
    expect(initialJsonSchemaValue(schema)).toEqual({ count: 2 });
    expect(initialJsonSchemaValue(true)).toBeUndefined();
    expect(initialJsonSchemaValue(false)).toBeUndefined();
    expect(mergeInitialFormValue(schema, { extra: 1 })).toEqual({ count: 2, extra: 1 });
    expect(mergeInitialFormValue({ type: 'string' }, 'typed')).toBe('typed');
    expect(mergeInitialFormValue({ type: 'string' }, undefined)).toBeUndefined();
  });

  test('coerces non-schema inputs safely', () => {
    expect(coerceJsonSchema(true)).toBe(true);
    expect(coerceJsonSchema({ type: 'string' })).toEqual({ type: 'string' });
    expect(coerceJsonSchema('nonsense')).toBe(true);
  });
});
