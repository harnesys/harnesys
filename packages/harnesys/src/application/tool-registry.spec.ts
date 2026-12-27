import { describe, expect, test } from 'bun:test';
import type { ErrorObject } from 'ajv';
import Ajv from 'ajv';
import { type ToolDefinition, tool } from '../ports/tools.ts';
import { formatAjvErrors, subtractDeniedTools, validateToolInput } from './tool-registry.ts';

function errorsFor(schema: unknown, data: unknown): ErrorObject[] {
  const ajv = new Ajv({ allErrors: true });
  ajv.validate(schema as never, data);
  return ajv.errors ?? [];
}

describe('tool', () => {
  test('carries idempotent metadata onto the tool definition', () => {
    const def = tool('demo', {
      description: 'Demo',
      input: { type: 'object' },
      execute: async () => null,
      idempotent: true,
    });
    expect(def.idempotent).toBe(true);
    expect(
      tool('plain', {
        description: 'Plain',
        input: { type: 'object' },
        execute: async () => null,
      }).idempotent,
    ).toBeUndefined();
  });
});

describe('validateToolInput', () => {
  test('draft-07 schema validates normally', () => {
    const schema = {
      type: 'object',
      properties: { a: { type: 'number' } },
      required: ['a'],
    };
    expect(validateToolInput(schema, { a: 1 }).ok).toBe(true);
    expect(validateToolInput(schema, { a: 'x' }).ok).toBe(false);
  });

  test('separately cloned schemas with the same $id validate without duplicate-id errors', () => {
    const schema = (id: string) => ({
      $id: id,
      type: 'object',
      properties: { value: { type: 'string' } },
      required: ['value'],
    });
    for (const id of ['urn:test:tools:draft07', 'urn:test:tools:draft2020']) {
      const first = schema(id);
      const second = schema(id);
      expect(validateToolInput(first, { value: 'a' })).toEqual({ ok: true });
      expect(validateToolInput(second, { value: 'b' })).toEqual({ ok: true });
      expect(validateToolInput(schema(id), { value: 1 }).ok).toBe(false);
    }
  });

  test('draft 2020-12 dialect from MCP servers does not throw', () => {
    const schema = {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      properties: { message: { type: 'string' } },
      required: ['message'],
      additionalProperties: false,
    };
    expect(validateToolInput(schema, { message: 'hi' }).ok).toBe(true);
    const bad = validateToolInput(schema, { wrong: 1 });
    expect(bad.ok).toBe(false);
    expect(bad.errors).toContain('message');
  });

  test('root required errors list received keys without values and hint wrappers', () => {
    const schema = {
      type: 'object',
      properties: { spec: { type: 'object' } },
      required: ['spec'],
    };
    const wrapped = validateToolInput(schema, {
      input: JSON.stringify({ spec: { secretToken: 'leak-me-123' } }),
    });
    expect(wrapped.ok).toBe(false);
    const errors = wrapped.errors ?? '';
    expect(errors).toContain("must have required property 'spec' — at (root)");
    expect(errors).toContain('; received keys: input');
    expect(errors).toContain(
      '; pass fields directly at the top level (do not wrap arguments in "input")',
    );
    expect(errors).toContain('; the "input" value is a JSON string');
    expect(errors).not.toContain('secretToken');
    expect(errors).not.toContain('leak-me-123');
  });

  test('object type errors on stringified JSON objects hint to pass the parsed object', () => {
    const schema = {
      type: 'object',
      properties: { spec: { type: 'object' } },
      required: ['spec'],
    };
    const result = validateToolInput(schema, {
      spec: JSON.stringify({ meta: { name: 'x' } }),
    });
    expect(result.ok).toBe(false);
    expect(result.errors).toContain('must be object — at /spec');
    expect(result.errors).toContain('pass the parsed object directly, do not stringify it');
  });

  test('root required errors sort and bound received keys and skip the hint for plain keys', () => {
    const schema = {
      type: 'object',
      properties: { spec: {} },
      required: ['spec'],
    };
    const many = validateToolInput(schema, {
      z: 1,
      a: 2,
      m: 3,
      b: 4,
      c: 5,
      d: 6,
      e: 7,
      f: 8,
      g: 9,
      h: 10,
    });
    expect(many.errors).toContain('; received keys: a, b, c, d, e, f, g, h, +2 more');
    expect(many.errors).not.toContain('pass fields directly');

    const wrapped = validateToolInput(schema, { arguments: { spec: { token: 'nope' } } });
    expect(wrapped.errors).toContain('; received keys: arguments');
    expect(wrapped.errors).toContain('do not wrap arguments in "arguments"');
    expect(wrapped.errors).not.toContain('JSON string');
    expect(wrapped.errors).not.toContain('nope');
  });
});

describe('subtractDeniedTools allowlist', () => {
  test('keeps core services, host run-context tools, and core-pack tools', () => {
    const plain = (name: string): ToolDefinition => ({
      name,
      description: name,
      input: { type: 'object', properties: {} },
      execute: () => 'ok',
    });
    const registry = new Map(
      ['keep', 'drop', 'load_tools', 'threads_history', 'ask_user'].map(
        (name): [string, ToolDefinition] => [name, plain(name)],
      ),
    );
    const out = subtractDeniedTools(registry, { tools: ['keep'], packs: { core: true } });
    expect([...out.keys()]).toEqual(['keep', 'load_tools', 'threads_history', 'ask_user']);
    const coreOff = subtractDeniedTools(registry, { tools: ['keep'], packs: {} });
    expect([...coreOff.keys()]).toEqual(['keep', 'load_tools', 'threads_history']);
  });
});

describe('formatAjvErrors', () => {
  test('simple type and required errors keep their message and path', () => {
    const schema = {
      type: 'object',
      properties: { a: { type: 'number' }, list: { type: 'array', items: { type: 'string' } } },
      required: ['a', 'list'],
    };
    const lines = formatAjvErrors(errorsFor(schema, { list: [1] }));
    expect(lines).toContain("must have required property 'a' — at (root)");
    expect(lines).toContain('must be string — at /list/0');
  });

  test('enum errors list the allowed values', () => {
    const schema = {
      type: 'object',
      properties: { mode: { type: 'string', enum: ['local', 'remote', 'dynamic'] } },
    };
    const lines = formatAjvErrors(errorsFor(schema, { mode: '-L' }));
    expect(lines).toEqual([
      'must be equal to one of the allowed values (allowed: "local", "remote", "dynamic") — at /mode',
    ]);
  });

  test('oneOf arms collapse to one summary line per instance path', () => {
    const schema = {
      type: 'object',
      properties: {
        action: {
          oneOf: [
            {
              type: 'object',
              required: ['key', 'value'],
              properties: { key: { type: 'string' }, value: { type: 'string' } },
            },
            { type: 'object', required: ['delta'], properties: { delta: { type: 'number' } } },
            { type: 'object', required: ['path'], properties: { path: { type: 'string' } } },
          ],
        },
      },
    };
    const errors = errorsFor(schema, { action: {} });
    expect(errors.some((error) => error.keyword === 'oneOf')).toBe(true);
    expect(errors.length).toBeGreaterThan(1);
    const lines = formatAjvErrors(errors);
    expect(lines).toEqual([
      'expected one of: requires key, value, requires delta, requires path — at /action',
    ]);
    expect(lines.join(' ')).not.toContain('must have required property');
  });

  test('arm summaries fall back to the shallow message without required errors', () => {
    const schema = {
      type: 'object',
      properties: {
        mode: { oneOf: [{ type: 'number' }, { type: 'boolean' }] },
      },
    };
    expect(formatAjvErrors(errorsFor(schema, { mode: 'x' }))).toEqual([
      'expected one of: must be number, must be boolean — at /mode',
    ]);
  });

  test('output is capped with a +N more tail line', () => {
    const properties: Record<string, unknown> = {};
    const data: Record<string, unknown> = {};
    for (let i = 0; i < 20; i += 1) {
      properties[`p${i}`] = { type: 'number' };
      data[`p${i}`] = 'wrong';
    }
    const lines = formatAjvErrors(errorsFor({ type: 'object', properties }, data));
    expect(lines).toHaveLength(13);
    expect(lines[12]).toBe('+8 more');
  });

  test('validateToolInput keeps the ok decision and reports a bounded string', () => {
    const schema = {
      type: 'object',
      properties: {
        action: {
          oneOf: [
            { type: 'object', required: ['key'] },
            { type: 'object', required: ['delta'] },
          ],
        },
      },
    };
    expect(validateToolInput(schema, { action: { key: 1 } }).ok).toBe(true);
    const bad = validateToolInput(schema, { action: {} });
    expect(bad.ok).toBe(false);
    expect(bad.errors).toContain('expected one of');
    expect(bad.errors).toContain(' — at /action');
  });

  test('combinator fallback ignores errors without a string schemaPath', () => {
    const parent: ErrorObject = {
      keyword: 'oneOf',
      instancePath: '/action',
      schemaPath: '#/properties/action/oneOf',
      params: {},
      message: 'matches exactly one schema in oneOf',
    };
    const stray: ErrorObject = {
      keyword: 'required',
      instancePath: '/action',
      schemaPath: '#/properties/action/anyOf/0/required',
      params: { missingProperty: 'key' },
      message: "must have required property 'key'",
    };
    Reflect.deleteProperty(stray, 'schemaPath');
    const lines = formatAjvErrors([parent, stray]);
    expect(lines).toEqual([
      'matches exactly one schema in oneOf — at /action',
      "must have required property 'key' — at /action",
    ]);
  });
});

describe('tool root strictness', () => {
  test('tool() marks plain object input as additionalProperties:false and rejects unknown keys', () => {
    const def = tool('strict_demo', {
      description: 'demo',
      input: {
        type: 'object',
        properties: { known: { type: 'string' } },
      },
      execute: () => null,
    });
    expect(def.input.additionalProperties).toBe(false);
    expect(validateToolInput(def.input, { known: 'ok' }).ok).toBe(true);
    const bad = validateToolInput(def.input, { known: 'ok', compact: true });
    expect(bad.ok).toBe(false);
    expect(bad.errors).toContain('additional');
  });
});
