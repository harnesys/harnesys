import { describe, expect, test } from 'bun:test';
import { EvalCriterionSchema } from './eval-lab-base.ts';
import {
  EvalCaseSchema,
  EvalSuiteDefinitionSchema,
  resolveEvalCaseTurns,
} from './eval-lab-core.ts';

const baseCase = {
  id: 'case-1',
  title: 'Case 1',
  workspace: { kind: 'none' as const },
  criteria: [],
  tags: [],
};

describe('EvalCaseSchema turns', () => {
  test('accepts prompt or turns, but not both or neither', () => {
    expect(EvalCaseSchema.safeParse({ ...baseCase, prompt: 'hello' }).success).toBe(true);
    expect(
      EvalCaseSchema.safeParse({
        ...baseCase,
        turns: [
          { role: 'user', text: 'hello' },
          { role: 'user', text: 'follow up' },
        ],
      }).success,
    ).toBe(true);
    expect(EvalCaseSchema.safeParse(baseCase).success).toBe(false);
    expect(
      EvalCaseSchema.safeParse({
        ...baseCase,
        prompt: 'hello',
        turns: [{ role: 'user', text: 'hi' }],
      }).success,
    ).toBe(false);
  });

  test('bounds turns and total characters', () => {
    expect(EvalCaseSchema.safeParse({ ...baseCase, turns: [] }).success).toBe(false);
    expect(
      EvalCaseSchema.safeParse({
        ...baseCase,
        turns: [{ role: 'user', text: 'x'.repeat(20_001) }],
      }).success,
    ).toBe(false);
  });

  test('resolveEvalCaseTurns normalizes prompt into a single user turn', () => {
    expect(resolveEvalCaseTurns({ prompt: 'hello' })).toEqual([{ role: 'user', text: 'hello' }]);
    expect(
      resolveEvalCaseTurns({
        turns: [{ role: 'user', text: 'a' }],
      }),
    ).toEqual([{ role: 'user', text: 'a' }]);
  });
});

describe('memory criteria and isolation', () => {
  test('parses memory criteria and requires a selector', () => {
    expect(
      EvalCriterionSchema.safeParse({ id: 'm1', kind: 'memory_has', key: 'city' }).success,
    ).toBe(true);
    expect(
      EvalCriterionSchema.safeParse({ id: 'm1', kind: 'memory_has', textContains: 'Paris' })
        .success,
    ).toBe(true);
    expect(EvalCriterionSchema.safeParse({ id: 'm1', kind: 'memory_has' }).success).toBe(false);
    expect(EvalCriterionSchema.safeParse({ id: 'm1', kind: 'memory_absent' }).success).toBe(false);
    expect(
      EvalCriterionSchema.safeParse({
        id: 'm1',
        kind: 'memory_count',
        op: 'gte',
        value: 1,
        scope: 'long',
      }).success,
    ).toBe(true);
    expect(
      EvalCriterionSchema.safeParse({ id: 'm1', kind: 'memory_count', op: 'gte', value: -1 })
        .success,
    ).toBe(false);
    expect(
      EvalCriterionSchema.safeParse({ id: 'm1', kind: 'memory_has', key: 'a', afterTurn: 0 })
        .success,
    ).toBe(false);
  });

  test('suite and case accept memory isolation override', () => {
    const suite = EvalSuiteDefinitionSchema.safeParse({
      schemaVersion: 1,
      name: 'Memory suite',
      description: '',
      tags: [],
      defaultRepeats: 1,
      scoring: { passRule: 'all_required' },
      requirements: {},
      memory: 'ephemeral',
      cases: [{ ...baseCase, prompt: 'remember', memory: 'shared' }],
    });
    expect(suite.success).toBe(true);
  });
});
