import { describe, expect, test } from 'bun:test';
import type { WorkflowJsonSchema, WorkflowNode } from '@harnesys/contracts';
import {
  parseWorkflowSpec,
  validateJsonSchemaDefinition,
  validateJsonSchemaValue,
  validateNodeOutput,
  validateWorkflowInputs,
  validateWorkflowOutputs,
} from './index.ts';

const AGENT_ID = '11111111-1111-4111-8111-111111111111';

function schemaCodes(schema: unknown): string[] {
  return validateJsonSchemaDefinition(schema).map((issue) => issue.code);
}

describe('validateJsonSchemaDefinition', () => {
  test('accepts valid draft 2020-12 schemas and boolean schemas', () => {
    expect(validateJsonSchemaDefinition(true)).toEqual([]);
    expect(validateJsonSchemaDefinition(false)).toEqual([]);
    expect(
      validateJsonSchemaDefinition({
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        type: 'object',
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 20 },
          tags: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 5 },
        },
        required: ['name'],
        additionalProperties: false,
      }),
    ).toEqual([]);
  });

  test('reports non-2020-12 dialects and Ajv compilation failures', () => {
    expect(
      schemaCodes({ $schema: 'http://json-schema.org/draft-07/schema#', type: 'string' }),
    ).toContain('schema_dialect');
    expect(
      schemaCodes({
        type: 'object',
        properties: { item: { $ref: '#/$defs/missing' } },
        $defs: { present: { type: 'string' } },
      }),
    ).toContain('schema_invalid');
  });

  test('reports contradictory constraints beyond structural checks', () => {
    expect(
      schemaCodes({
        type: 'object',
        properties: { only: { type: 'string' } },
        additionalProperties: false,
        minProperties: 3,
      }),
    ).toContain('schema_contradiction');
    expect(
      schemaCodes({ type: 'string', enum: [1, 2, 3] }),
    ).toContain('schema_contradiction');
    expect(
      schemaCodes({ type: 'string', const: 42 }),
    ).toContain('schema_contradiction');
    expect(
      schemaCodes({ type: 'string', minLength: 5, maxLength: 2 }),
    ).toContain('schema_contradiction');
    expect(
      schemaCodes({ type: 'object', required: ['a', 'b'], maxProperties: 1 }),
    ).toContain('schema_contradiction');
    expect(
      validateJsonSchemaDefinition({
        type: 'object',
        properties: { name: { type: 'string' } },
        required: ['name', 'missing'],
        additionalProperties: false,
      }).some((issue) => issue.message.includes('missing')),
    ).toBe(true);
    expect(schemaCodes({ type: 'string', pattern: '[' })).toContain('schema_invalid');
  });

  test('rejects non-schema values', () => {
    expect(validateJsonSchemaDefinition('nope').length).toBeGreaterThan(0);
  });

  test('attaches deterministic actions to schema issues', () => {
    const issues = validateJsonSchemaDefinition({ type: 'string', minLength: 5, maxLength: 2 });
    expect(issues.length).toBeGreaterThan(0);
    for (const issue of issues) {
      expect(typeof issue.action).toBe('string');
      expect(issue.action?.trim().length ?? 0).toBeGreaterThan(0);
    }
  });
});

describe('validateJsonSchemaValue', () => {
  const schema: WorkflowJsonSchema = {
    type: 'object',
    properties: {
      name: { type: 'string', minLength: 1 },
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: { id: { type: 'integer' } },
          required: ['id'],
        },
      },
    },
    required: ['name'],
    additionalProperties: false,
  };

  test('validates values and returns paths for Ajv errors', () => {
    expect(validateJsonSchemaValue(schema, { name: 'a', items: [{ id: 1 }] })).toEqual({
      ok: true,
      errors: [],
    });
    const missing = validateJsonSchemaValue(schema, {});
    expect(missing.ok).toBe(false);
    expect(missing.errors.some((error) => error.path.join('.') === 'name')).toBe(true);
    const extra = validateJsonSchemaValue(schema, { name: 'a', extra: true });
    expect(extra.errors.some((error) => error.path.join('.') === 'extra')).toBe(true);
    const nested = validateJsonSchemaValue(schema, { name: 'a', items: [{}] });
    expect(nested.errors.some((error) => error.path.join('.') === 'items.0.id')).toBe(true);
  });

  test('handles boolean schemas and uncompilable schemas', () => {
    expect(validateJsonSchemaValue(true, { anything: true }).ok).toBe(true);
    expect(validateJsonSchemaValue(false, { anything: true }).ok).toBe(false);
    const broken = validateJsonSchemaValue(
      { type: 'object', properties: { x: { $ref: '#/$defs/nope' } } },
      {},
    );
    expect(broken.ok).toBe(false);
    expect(broken.errors[0]?.message).toContain('does not compile');
  });
});

describe('workflow schema helpers', () => {
  const spec = parseWorkflowSpec({
    meta: { name: 'Inputs' },
    inputs: {
      type: 'object',
      properties: { target: { type: 'string' }, count: { type: 'integer', minimum: 1 } },
      required: ['target'],
      additionalProperties: false,
    },
    outputs: {
      type: 'object',
      properties: { ok: { type: 'boolean' } },
      required: ['ok'],
    },
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'done', type: 'end' },
      ],
      edges: [{ id: 'e1', from: 'start', fromHandle: 'out', to: 'done' }],
    },
  });

  test('validates workflow inputs and outputs against spec schemas', () => {
    expect(validateWorkflowInputs(spec, { target: 'main', count: 2 }).ok).toBe(true);
    const invalid = validateWorkflowInputs(spec, { count: 0, extra: true });
    expect(invalid.ok).toBe(false);
    expect(invalid.errors.some((error) => error.path.join('.') === 'target')).toBe(true);
    expect(invalid.errors.some((error) => error.path.join('.') === 'count')).toBe(true);
    expect(validateWorkflowOutputs(spec, { ok: true }).ok).toBe(true);
    expect(validateWorkflowOutputs(spec, {}).ok).toBe(false);
  });

  test('validates node output schemas', () => {
    const node = {
      id: 'agent1',
      type: 'agent',
      prompt: 'x',
      agentId: AGENT_ID,
      outputSchema: {
        type: 'object',
        properties: { summary: { type: 'string' } },
        required: ['summary'],
      },
    } as WorkflowNode;
    expect(validateNodeOutput(node, { summary: 'ok' }).ok).toBe(true);
    expect(validateNodeOutput(node, {}).ok).toBe(false);
    const noSchema = { id: 'n', type: 'note', text: 'x' } as WorkflowNode;
    expect(validateNodeOutput(noSchema, { anything: true }).ok).toBe(true);
  });
});
