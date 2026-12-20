import { describe, expect, test } from 'bun:test';
import {
  jsonSchemaArrayItemSchema,
  jsonSchemaDescription,
  jsonSchemaEffectiveFormSchema,
  jsonSchemaEnumValues,
  jsonSchemaKind,
  jsonSchemaNullable,
  jsonSchemaObjectProperties,
  jsonSchemaRequiredKeys,
  jsonSchemaTitle,
  jsonSchemaTypeList,
  resolvedJsonSchemaObject,
  resolveJsonSchema,
} from './json-schema-resolve';

const ROOT = {
  $defs: {
    name: { type: 'string', title: 'Name', description: 'Display name', minLength: 1 },
    tags: { type: 'array', items: { type: 'string' } },
    loop: { $ref: '#/$defs/loop' },
  },
  type: 'object',
  required: ['name'],
  properties: {
    name: { $ref: '#/$defs/name' },
    age: { type: 'integer', minimum: 0 },
    role: { type: 'string', enum: ['admin', 'user'] },
    flag: { type: 'boolean', nullable: true },
    tags: { $ref: '#/$defs/tags' },
    extra: {},
    tuple: { type: 'array', prefixItems: [{ type: 'number' }, { type: 'string' }] },
    broken: { $ref: '#/$defs/loop' },
  },
};

describe('json schema resolution', () => {
  test('resolves local $ref and degrades cycles/unknown refs to true', () => {
    const resolved = resolveJsonSchema({ $ref: '#/$defs/name' }, ROOT);
    expect(resolved).toBe(ROOT.$defs.name);
    expect(resolveJsonSchema({ $ref: '#/$defs/loop' }, ROOT)).toBe(true);
    expect(resolveJsonSchema({ $ref: '#/$defs/missing' }, ROOT)).toBe(true);
    expect(resolveJsonSchema({ $ref: 'https://example.com/schema' }, ROOT)).toBe(true);
    expect(resolveJsonSchema(true, ROOT)).toBe(true);
    expect(resolvedJsonSchemaObject(false)).toBeNull();
  });

  test('classifies kinds including inference and nullability', () => {
    expect(jsonSchemaKind({ type: 'string' })).toBe('string');
    expect(jsonSchemaKind({ type: 'integer' })).toBe('integer');
    expect(jsonSchemaKind({ type: ['null', 'number'] })).toBe('number');
    expect(jsonSchemaKind({ type: ['null'] })).toBe('unknown');
    expect(jsonSchemaKind({ enum: ['a', 'b'] })).toBe('enum');
    expect(jsonSchemaKind({ const: 5 })).toBe('enum');
    expect(jsonSchemaKind({ properties: { a: { type: 'string' } } })).toBe('object');
    expect(jsonSchemaKind({ items: { type: 'string' } })).toBe('array');
    expect(jsonSchemaKind({})).toBe('unknown');
    expect(jsonSchemaKind(true)).toBe('unknown');
    expect(jsonSchemaTypeList({ type: ['string', 'null'] })).toEqual(['string', 'null']);
    expect(jsonSchemaNullable({ type: ['string', 'null'] })).toBe(true);
    expect(jsonSchemaNullable({ type: 'string', nullable: true })).toBe(true);
    expect(jsonSchemaNullable({ type: 'string' })).toBe(false);
  });

  test('effective form schema picks the first non-null anyOf/oneOf branch', () => {
    expect(
      jsonSchemaEffectiveFormSchema({
        anyOf: [{ type: 'null' }, { type: 'object', properties: { a: { type: 'string' } } }],
      }),
    ).toEqual({ type: 'object', properties: { a: { type: 'string' } } });
    expect(
      jsonSchemaEffectiveFormSchema({ oneOf: [{ type: 'string' }, { type: 'number' }] }),
    ).toEqual({
      type: 'string',
    });
    expect(jsonSchemaEffectiveFormSchema({})).toBe(true);
  });

  test('exposes enum/const, titles, descriptions and required keys', () => {
    expect(jsonSchemaEnumValues({ enum: [1, 'a'] })).toEqual([1, 'a']);
    expect(jsonSchemaEnumValues({ const: false })).toEqual([false]);
    expect(jsonSchemaEnumValues({ type: 'string' })).toBeNull();
    expect(jsonSchemaTitle(ROOT.properties.name, ROOT)).toBe('Name');
    expect(jsonSchemaDescription(ROOT.properties.name, ROOT)).toBe('Display name');
    expect(jsonSchemaTitle({ title: '' })).toBeUndefined();
    expect(jsonSchemaDescription({ description: 'x' })).toBe('x');
    expect(jsonSchemaRequiredKeys(ROOT)).toEqual(['name']);
    expect(jsonSchemaRequiredKeys({ required: ['a', 1] })).toEqual(['a']);
  });

  test('lists object properties and resolves array item schemas', () => {
    const properties = jsonSchemaObjectProperties(ROOT, ROOT);
    expect(properties.map((entry) => entry.key)).toEqual([
      'name',
      'age',
      'role',
      'flag',
      'tags',
      'extra',
      'tuple',
      'broken',
    ]);
    expect(properties[0]).toEqual({
      key: 'name',
      schema: { $ref: '#/$defs/name' },
      required: true,
    });
    expect(properties[1]?.required).toBe(false);
    expect(jsonSchemaArrayItemSchema({ type: 'array', items: { type: 'integer' } })).toEqual({
      type: 'integer',
    });
    expect(jsonSchemaArrayItemSchema({ type: 'array', items: { type: 'integer' } }, ROOT)).toEqual({
      type: 'integer',
    });
    expect(
      jsonSchemaArrayItemSchema({ type: 'array', prefixItems: [{ type: 'string' }], items: false }),
    ).toEqual({ type: 'string' });
    expect(jsonSchemaArrayItemSchema({ type: 'array', items: [false, true] })).toBe(false);
    expect(jsonSchemaArrayItemSchema({ type: 'array' })).toBe(true);
  });
});
