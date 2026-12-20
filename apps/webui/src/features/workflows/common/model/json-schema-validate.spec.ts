import { describe, expect, test } from 'bun:test';
import type { JsonSchema } from './json-schema-types';
import {
  deepJsonEqual,
  parseJsonText,
  validateJsonSchemaValue,
  validateWorkflowInputs,
} from './json-schema-validate';

function messages(schema: JsonSchema, value: unknown) {
  return validateJsonSchemaValue(schema, value).map((issue) => issue.message);
}

function paths(schema: JsonSchema, value: unknown) {
  return validateJsonSchemaValue(schema, value).map((issue) => issue.path.join('.'));
}

describe('safe JSON parsing', () => {
  test('parses valid JSON and reports errors without throwing', () => {
    expect(parseJsonText('')).toEqual({ ok: true, value: undefined });
    expect(parseJsonText('{"a":1}')).toEqual({ ok: true, value: { a: 1 } });
    const invalid = parseJsonText('{bad');
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.error.length).toBeGreaterThan(0);
    }
  });

  test('deep equality is structural', () => {
    expect(deepJsonEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBe(true);
    expect(deepJsonEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(deepJsonEqual([1, 2], [2, 1])).toBe(false);
    expect(deepJsonEqual(null, null)).toBe(true);
  });
});

describe('JSON schema validation subset', () => {
  test('types, required, undefined and boolean schemas', () => {
    expect(messages({ type: 'string' }, 'a')).toEqual([]);
    expect(messages({ type: 'string' }, 1)).toEqual(['Must be a string']);
    expect(messages({ type: 'string' }, undefined)).toEqual(['Value is required']);
    expect(messages({ type: 'integer' }, 1.5)).toEqual(['Must be an integer']);
    expect(messages({ type: 'number' }, Number.NaN)).toEqual(['Must be a number']);
    expect(messages({ type: ['string', 'null'] }, null)).toEqual([]);
    expect(messages({ type: ['string', 'number'] }, true)).toEqual([
      'Must be one of: string, number',
    ]);
    expect(messages(true, 'anything')).toEqual([]);
    expect(messages(false, 'anything')).toEqual(['Value is not allowed']);
    expect(messages({ type: 'string', nullable: true }, null)).toEqual([]);
  });

  test('enum and const', () => {
    expect(messages({ enum: ['a', 'b'] }, 'b')).toEqual([]);
    expect(messages({ enum: ['a', 'b'] }, 'c')).toEqual(['Must be one of the allowed values']);
    expect(messages({ const: 5 }, 5)).toEqual([]);
    expect(messages({ const: 5 }, 6)).toEqual(['Must equal 5']);
  });

  test('string and number constraints', () => {
    expect(messages({ type: 'string', minLength: 2, maxLength: 3 }, 'abc')).toEqual([]);
    expect(messages({ type: 'string', minLength: 2 }, 'a')).toEqual([
      'Must be at least 2 characters',
    ]);
    expect(messages({ type: 'string', maxLength: 1 }, 'abc')).toEqual([
      'Must be at most 1 characters',
    ]);
    expect(messages({ type: 'string', pattern: '^a+$' }, 'aaa')).toEqual([]);
    expect(messages({ type: 'string', pattern: '^a+$' }, 'b')).toEqual(['Must match pattern ^a+$']);
    expect(messages({ type: 'string', pattern: '([' }, 'x')).toEqual([]);
    expect(messages({ type: 'number', minimum: 1, maximum: 5 }, 3)).toEqual([]);
    expect(messages({ type: 'number', minimum: 1 }, 0.5)).toEqual(['Must be at least 1']);
    expect(messages({ type: 'number', maximum: 5 }, 6)).toEqual(['Must be at most 5']);
    expect(messages({ type: 'number', exclusiveMinimum: 1 }, 1)).toEqual([
      'Must be greater than 1',
    ]);
    expect(messages({ type: 'number', exclusiveMaximum: 5 }, 5)).toEqual(['Must be less than 5']);
    expect(messages({ type: 'number', multipleOf: 0.5 }, 1.5)).toEqual([]);
    expect(messages({ type: 'number', multipleOf: 2 }, 3)).toEqual(['Must be a multiple of 2']);
  });

  test('objects: required, properties, additionalProperties, bounds', () => {
    const schema = {
      type: 'object',
      required: ['name'],
      properties: { name: { type: 'string' }, age: { type: 'integer', minimum: 0 } },
      additionalProperties: false,
    };
    expect(validateJsonSchemaValue(schema, { name: 'Ada', age: 36 })).toEqual([]);
    expect(paths(schema, { age: -1 })).toEqual(['name', 'age']);
    expect(messages(schema, { age: -1 }).sort()).toEqual([
      'Must be at least 0',
      'Value is required',
    ]);
    expect(messages(schema, { name: 'Ada', extra: true })).toEqual([
      'Additional property is not allowed',
    ]);
    expect(messages({ type: 'object', minProperties: 2 }, { a: 1 })).toEqual([
      'Must have at least 2 properties',
    ]);
    expect(messages({ type: 'object', maxProperties: 1 }, { a: 1, b: 2 })).toEqual([
      'Must have at most 1 properties',
    ]);
    expect(
      messages({ type: 'object', additionalProperties: { type: 'number' } }, { x: 'no' }),
    ).toEqual(['Must be a number']);
    expect(messages({ properties: { a: { type: 'string' } } }, { a: 1 })).toEqual([
      'Must be a string',
    ]);
  });

  test('arrays: bounds, items, tuples, uniqueness', () => {
    const schema = {
      type: 'array',
      minItems: 1,
      maxItems: 3,
      uniqueItems: true,
      items: { type: 'string', minLength: 1 },
    };
    expect(validateJsonSchemaValue(schema, ['a', 'b'])).toEqual([]);
    expect(messages(schema, [])).toEqual(['Must have at least 1 items']);
    expect(messages(schema, ['a', 'b', 'c', 'd'])).toEqual(['Must have at most 3 items']);
    expect(messages(schema, ['a', ''])).toEqual(['Must be at least 1 characters']);
    expect(paths(schema, ['a', 'a'])).toEqual(['1']);
    const tuple = { type: 'array', prefixItems: [{ type: 'number' }], items: { type: 'string' } };
    expect(validateJsonSchemaValue(tuple, [1, 'a', 'b'])).toEqual([]);
    expect(messages(tuple, ['no', 2])).toEqual(['Must be a number', 'Must be a string']);
    const draftTuple = { type: 'array', items: [{ type: 'number' }], additionalItems: false };
    expect(messages(draftTuple, ['no'])).toEqual(['Must be a number']);
    expect(messages(draftTuple, [1, 2])).toEqual(['Value is not allowed']);
  });

  test('combinators and conditional schemas', () => {
    expect(messages({ allOf: [{ type: 'string' }, { minLength: 2 }] }, 'a')).toEqual([
      'Must be at least 2 characters',
    ]);
    expect(messages({ anyOf: [{ type: 'string' }, { type: 'number' }] }, true)).toEqual([
      'Must match at least one schema',
    ]);
    expect(messages({ anyOf: [{ type: 'string' }, { type: 'number' }] }, 2)).toEqual([]);
    expect(messages({ oneOf: [{ type: 'string' }, { minLength: 1 }] }, 'a')).toEqual([
      'Must match only one schema',
    ]);
    expect(messages({ oneOf: [{ type: 'string' }, { type: 'number' }] }, true)).toEqual([
      'Must match at least one schema',
    ]);
    expect(messages({ not: { type: 'string' } }, 'a')).toEqual(['Value is not allowed']);
    expect(messages({ not: { type: 'string' } }, 1)).toEqual([]);
    const conditional: JsonSchema = JSON.parse(
      '{"if":{"properties":{"kind":{"const":"x"}},"required":["kind"]},"then":{"required":["value"]},"else":{"required":["other"]}}',
    );
    expect(messages(conditional, { kind: 'x' })).toEqual(['Value is required']);
    expect(validateJsonSchemaValue(conditional, { kind: 'x', value: 1 })).toEqual([]);
    expect(messages(conditional, { kind: 'y' })).toEqual(['Value is required']);
  });

  test('resolves local refs and guards recursive schemas', () => {
    const schema = {
      $defs: {
        name: { type: 'string', minLength: 2 },
        node: {
          type: 'object',
          properties: {
            value: { $ref: '#/$defs/name' },
            next: { $ref: '#/$defs/node' },
          },
        },
        loop: { $ref: '#/$defs/loop' },
      },
      type: 'object',
      required: ['value'],
      properties: {
        value: { $ref: '#/$defs/name' },
        next: { $ref: '#/$defs/node' },
        loop: { $ref: '#/$defs/loop' },
      },
    };
    expect(validateJsonSchemaValue(schema, { value: 'ab', next: { value: 'cd' } })).toEqual([]);
    expect(messages(schema, { value: 'a' })).toEqual(['Must be at least 2 characters']);
    expect(validateJsonSchemaValue(schema, { value: 'ab', loop: { anything: true } })).toEqual([]);
  });

  test('workflow inputs must be an object', () => {
    expect(validateWorkflowInputs({ type: 'object' }, { a: 1 })).toEqual([]);
    expect(validateWorkflowInputs({}, { a: 1 })).toEqual([]);
    expect(
      validateWorkflowInputs({ type: 'object' }, 'nope').map((issue) => issue.message),
    ).toEqual(['Must be an object', 'Inputs must be a JSON object']);
    expect(validateWorkflowInputs({}, undefined).map((issue) => issue.message)).toEqual([
      'Value is required',
      'Inputs must be a JSON object',
    ]);
  });
});
