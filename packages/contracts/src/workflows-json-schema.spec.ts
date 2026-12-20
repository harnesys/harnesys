import { describe, expect, test } from 'bun:test';
import { findWorkflowJsonSchemaIssues, WorkflowJsonSchemaSchema } from './workflows-json-schema.ts';

describe('JSON Schema structural validation', () => {
  test('accepts draft 2020-12 schemas and boolean schemas', () => {
    expect(
      WorkflowJsonSchemaSchema.safeParse({
        type: 'object',
        properties: { name: { type: 'string', minLength: 1, maxLength: 20 } },
        required: ['name'],
        additionalProperties: false,
      }).success,
    ).toBe(true);
    expect(WorkflowJsonSchemaSchema.safeParse(true).success).toBe(true);
    expect(WorkflowJsonSchemaSchema.safeParse({ type: ['string', 'null'] }).success).toBe(true);
  });

  test('reports contradictory constraints', () => {
    const missingRequired = findWorkflowJsonSchemaIssues({
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name', 'missing'],
      additionalProperties: false,
    });
    expect(missingRequired.some((issue) => issue.message.includes('missing'))).toBe(true);
    expect(
      findWorkflowJsonSchemaIssues({ type: 'string', minLength: 5, maxLength: 2 }).length,
    ).toBeGreaterThan(0);
    expect(
      findWorkflowJsonSchemaIssues({ type: 'number', minimum: 10, maximum: 2 }).length,
    ).toBeGreaterThan(0);
    expect(findWorkflowJsonSchemaIssues({ type: 'string', enum: [] }).length).toBeGreaterThan(0);
    expect(findWorkflowJsonSchemaIssues({ const: 'a', enum: ['b'] }).length).toBeGreaterThan(0);
    expect(findWorkflowJsonSchemaIssues({ type: 'string', pattern: '[' }).length).toBeGreaterThan(
      0,
    );
    expect(findWorkflowJsonSchemaIssues({ type: 'string', properties: {} }).length).toBeGreaterThan(
      0,
    );
    expect(
      WorkflowJsonSchemaSchema.safeParse({ type: 'string', minLength: 5, maxLength: 2 }).success,
    ).toBe(false);
  });

  test('rejects over-deep nesting and invalid schema shapes', () => {
    let nested: Record<string, unknown> = { type: 'string' };
    for (let index = 0; index < 40; index += 1) {
      nested = { type: 'object', properties: { next: nested } };
    }
    expect(
      findWorkflowJsonSchemaIssues(nested).some((issue) => issue.message.includes('nesting')),
    ).toBe(true);
    expect(WorkflowJsonSchemaSchema.safeParse({ type: 'object', properties: 'nope' }).success).toBe(
      false,
    );
  });
});
