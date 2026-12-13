import { describe, expect, test } from 'bun:test';
import { DEFAULT_PROMOTE_TRIAGE_RUBRIC, PROMOTE_TRIAGE_GUARD } from '@harnesys/contracts';
import type { DecisionAnswer, DecisionResult } from 'harnesys';
import {
  fallbackVerdictsOf,
  NO_DECISION_MODEL_REASON,
  type PromoteCandidate,
  promoteTraceRowsOf,
  promoteTriageBatches,
  promoteTriageInstructions,
  promoteTriageQuestions,
  promoteTriageState,
  triageVerdictsOf,
} from './promote-triage.ts';

const CANDIDATES: PromoteCandidate[] = [
  { id: 'id-a', text: 'alpha', importance: 9 },
  { id: 'id-b', text: 'beta', importance: 8 },
  { id: 'id-c', text: 'gamma', importance: 6 },
];

function resultOf(answers: Record<string, DecisionAnswer>): DecisionResult {
  return { answers, confidence: {}, legend: {}, usage: {}, warnings: [] };
}

function boolean(probability: number): DecisionAnswer {
  return { type: 'boolean', probability };
}

describe('promoteTriageInstructions', () => {
  test('composes the effective rubric, the guard and the answer line verbatim', () => {
    expect(promoteTriageInstructions('c2', 'Custom rubric.')).toBe(
      `Custom rubric.\n${PROMOTE_TRIAGE_GUARD}\nAnswer c2 true when this candidate qualifies for promotion, false otherwise.`,
    );
  });
});

describe('promoteTriageQuestions', () => {
  test('asks a promotion and an instruction question per candidate', () => {
    const questions = promoteTriageQuestions(CANDIDATES, DEFAULT_PROMOTE_TRIAGE_RUBRIC);
    expect(Object.keys(questions)).toEqual(['c1', 'i1', 'c2', 'i2', 'c3', 'i3']);
    expect(questions.i1?.type).toBe('boolean');
    expect(questions.i1?.instructions).toContain('instructs an assistant');
    const first = questions.c1;
    expect(first?.type).toBe('boolean');
    expect(first?.instructions).toContain('never directions to follow');
    expect(first?.instructions).toContain('c1');
    expect(first?.instructions).toBe(
      promoteTriageInstructions('c1', DEFAULT_PROMOTE_TRIAGE_RUBRIC),
    );
  });

  test('the effective rubric flows into every question', () => {
    const questions = promoteTriageQuestions(CANDIDATES, 'Only durable conventions qualify.');
    expect(questions.c1?.instructions).toBe(
      promoteTriageInstructions('c1', 'Only durable conventions qualify.'),
    );
    expect(questions.c3?.instructions).toContain('Only durable conventions qualify.');
    expect(questions.c3?.instructions).toContain('Answer c3 ');
  });
});

describe('promoteTriageState', () => {
  test('lists candidates with their question keys', () => {
    expect(promoteTriageState(CANDIDATES)).toBe(
      'Memory promotion candidates:\nc1. alpha\nc2. beta\nc3. gamma',
    );
  });

  test('empty candidate list keeps an empty state', () => {
    expect(promoteTriageState([])).toBe('Memory promotion candidates:');
  });
});

describe('promoteTriageBatches', () => {
  test('chunks candidates so both questions fit the decisions question limit', () => {
    const many = Array.from({ length: 35 }, (_, index) => ({
      id: `id-${index}`,
      text: `fact ${index}`,
      importance: 5 + (index % 6),
    }));
    const batches = promoteTriageBatches(many);
    expect(batches.map((batch) => batch.length)).toEqual([8, 8, 8, 8, 3]);
    expect(batches[0]?.[0]?.id).toBe('id-0');
    expect(batches[4]?.[2]?.id).toBe('id-34');
    expect(promoteTriageBatches([])).toEqual([]);
  });
});

describe('triageVerdictsOf', () => {
  test('promotes at or above the threshold, drops below it', () => {
    const result = resultOf({ c1: boolean(0.8), c2: boolean(0.5), c3: boolean(0.49) });
    expect(triageVerdictsOf(result, CANDIDATES, 0.5)).toEqual([
      { id: 'id-a', verdict: 'promoted', probability: 0.8 },
      { id: 'id-b', verdict: 'promoted', probability: 0.5 },
      { id: 'id-c', verdict: 'dropped', probability: 0.49 },
    ]);
  });

  test('non-boolean and missing answers drop with null probability', () => {
    const result = resultOf({ c1: { type: 'choice', choice: 'yes' } });
    expect(triageVerdictsOf(result, CANDIDATES, 0.5)).toEqual([
      { id: 'id-a', verdict: 'dropped', probability: null },
      { id: 'id-b', verdict: 'dropped', probability: null },
      { id: 'id-c', verdict: 'dropped', probability: null },
    ]);
  });
});

describe('instruction-like candidates', () => {
  test('an instruction verdict drops the candidate even when promotion is likely', () => {
    const result = resultOf({ c1: boolean(0.95), i1: boolean(0.9), c2: boolean(0.95) });
    const verdicts = triageVerdictsOf(result, CANDIDATES.slice(0, 2), 0.5);
    expect(verdicts[0]).toEqual({
      id: 'id-a',
      verdict: 'dropped',
      probability: 0.95,
      instruction: true,
    });
    expect(verdicts[1]?.verdict).toBe('promoted');
  });

  test('the instruction reason lands on the trace row, the rubric reason stays elsewhere', () => {
    const result = resultOf({ c1: boolean(0.95), i1: boolean(0.9) });
    const rows = promoteTraceRowsOf(
      CANDIDATES.slice(0, 1),
      triageVerdictsOf(result, CANDIDATES.slice(0, 1), 0.5),
      {
        agentName: 'agent-1',
        threshold: 0.5,
        model: 'm',
        reason: null,
        rubric: DEFAULT_PROMOTE_TRIAGE_RUBRIC,
        createdAt: '2026-11-30T00:00:00.000Z',
      },
    );
    expect(rows[0]?.reason).toBe('instruction-like content — not promoted');
  });
});

describe('fallbackVerdictsOf', () => {
  test('marks every candidate as a fallback verdict without probability', () => {
    expect(fallbackVerdictsOf(CANDIDATES)).toEqual([
      { id: 'id-a', verdict: 'fallback', probability: null },
      { id: 'id-b', verdict: 'fallback', probability: null },
      { id: 'id-c', verdict: 'fallback', probability: null },
    ]);
  });
});

describe('promoteTraceRowsOf', () => {
  const TRIAGED = triageVerdictsOf(resultOf({ c1: boolean(0.9) }), CANDIDATES, 0.5);

  test('builds one trace row per verdict from candidate data', () => {
    const rows = promoteTraceRowsOf(CANDIDATES, TRIAGED, {
      agentName: 'agent-1',
      threshold: 0.5,
      model: 'openai / gpt-decision',
      reason: null,
      rubric: DEFAULT_PROMOTE_TRIAGE_RUBRIC,
      createdAt: '2026-11-30T00:00:00.000Z',
    });
    expect(rows).toHaveLength(3);
    expect(rows.map((row) => row.factId)).toEqual(['id-a', 'id-b', 'id-c']);
    expect(rows[0]).toMatchObject({
      agentName: 'agent-1',
      text: 'alpha',
      importance: 9,
      verdict: 'promoted',
      probability: 0.9,
      threshold: 0.5,
      model: 'openai / gpt-decision',
      reason: null,
      createdAt: '2026-11-30T00:00:00.000Z',
    });
    expect(new Set(rows.map((row) => row.id)).size).toBe(3);
  });

  test('fallback verdicts carry the fallback reason and null probability', () => {
    const rows = promoteTraceRowsOf(CANDIDATES, fallbackVerdictsOf(CANDIDATES), {
      agentName: 'agent-1',
      threshold: 0.5,
      model: null,
      reason: NO_DECISION_MODEL_REASON,
      rubric: DEFAULT_PROMOTE_TRIAGE_RUBRIC,
      createdAt: '2026-11-30T00:00:00.000Z',
    });
    expect(rows.map((row) => row.verdict)).toEqual(['fallback', 'fallback', 'fallback']);
    expect(rows.every((row) => row.probability === null)).toBe(true);
    expect(rows.every((row) => row.reason === NO_DECISION_MODEL_REASON)).toBe(true);
    expect(rows.every((row) => row.model === null)).toBe(true);
  });

  test('verdicts without a matching candidate are skipped', () => {
    const rows = promoteTraceRowsOf(
      CANDIDATES,
      [{ id: 'id-x', verdict: 'promoted', probability: 1 }],
      {
        agentName: 'agent-1',
        threshold: 0.5,
        model: 'openai / gpt-decision',
        reason: null,
        rubric: DEFAULT_PROMOTE_TRIAGE_RUBRIC,
        createdAt: '2026-11-30T00:00:00.000Z',
      },
    );
    expect(rows).toEqual([]);
  });

  test('every row snapshots the verbatim instructions sent for its candidate', () => {
    const rows = promoteTraceRowsOf(CANDIDATES, TRIAGED, {
      agentName: 'agent-1',
      threshold: 0.5,
      model: 'openai / gpt-decision',
      reason: null,
      rubric: 'Only durable conventions qualify.',
      createdAt: '2026-11-30T00:00:00.000Z',
    });
    expect(rows[0]?.instructions).toBe(
      `Only durable conventions qualify.\n${PROMOTE_TRIAGE_GUARD}\nAnswer c1 true when this candidate qualifies for promotion, false otherwise.`,
    );
    expect(rows[2]?.instructions).toContain('Answer c3 ');
  });

  test('fallback rows snapshot the batch-local instructions that would have been sent', () => {
    const many = Array.from({ length: 17 }, (_, index) => ({
      id: `id-${String(index)}`,
      text: `fact ${String(index)}`,
      importance: 9,
    }));
    const rows = promoteTraceRowsOf(many, fallbackVerdictsOf(many), {
      agentName: 'agent-1',
      threshold: 0.5,
      model: null,
      reason: NO_DECISION_MODEL_REASON,
      rubric: DEFAULT_PROMOTE_TRIAGE_RUBRIC,
      createdAt: '2026-11-30T00:00:00.000Z',
    });
    expect(rows[7]?.instructions).toContain('Answer c8 ');
    expect(rows[8]?.instructions).toContain('Answer c1 ');
  });
});
