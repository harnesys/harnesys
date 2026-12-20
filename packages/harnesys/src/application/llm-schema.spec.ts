import { describe, expect, test } from 'bun:test';
import {
  formatStructuredIssues,
  repairPromptFor,
  validateOutputSchema,
  validateStructuredOutput,
  validateStructuredValue,
} from './llm-schema.ts';

const SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['pass', 'fail'] },
    score: { type: 'integer', minimum: 0 },
  },
  required: ['verdict', 'score'],
  additionalProperties: false,
};

describe('structured output validation', () => {
  test('validates draft 2020-12 values and reports precise diagnostics', () => {
    expect(validateStructuredValue(SCHEMA, { verdict: 'pass', score: 3 })).toEqual({
      ok: true,
      value: { verdict: 'pass', score: 3 },
      issues: [],
    });
    const bad = validateStructuredValue(SCHEMA, { verdict: 'maybe', extra: true });
    expect(bad.ok).toBe(false);
    expect(bad.issues.map((issue) => issue.keyword)).toEqual(
      expect.arrayContaining(['enum', 'required', 'additionalProperties']),
    );
    expect(bad.message).toContain('missing required property "score"');
    expect(bad.message).toContain('unexpected property "extra"');
  });

  test('parses fenced JSON text and rejects invalid JSON', () => {
    const ok = validateStructuredOutput('```json\n{"verdict":"fail","score":0}\n```', SCHEMA);
    expect(ok.ok).toBe(true);
    expect(ok.value).toEqual({ verdict: 'fail', score: 0 });
    const bad = validateStructuredOutput('not json', SCHEMA);
    expect(bad.ok).toBe(false);
    expect(bad.issues[0]?.keyword).toBe('json');
  });

  test('reports invalid schemas instead of throwing', () => {
    const result = validateOutputSchema({ type: 'object', required: 'nope' });
    expect(result.ok).toBe(false);
    expect(result.message).toContain('invalid JSON Schema');
  });

  test('repair prompt includes schema, diagnostics and raw response', () => {
    const result = validateStructuredValue(SCHEMA, { verdict: 'pass' });
    const prompt = repairPromptFor({
      schema: SCHEMA,
      rawText: '{"verdict":"pass"}',
      issues: result.issues,
    });
    expect(prompt).toContain('required property "score"');
    expect(prompt).toContain('{"verdict":"pass"}');
    expect(prompt).toContain('Return only the corrected JSON');
    expect(formatStructuredIssues(result.issues)).toContain('score');
  });
});
