import { describe, expect, test } from 'bun:test';
import type { EvalCriterion, EvalRunStats } from '@harnesys/contracts';
import type { EvalGradeContext } from '../../domain/eval/eval-grader.port.ts';
import { evaluateDeclarativeCriterion } from './local-eval-checker.rules.ts';

const stats: EvalRunStats = {
  wallTimeMs: 100,
  steps: 1,
  toolCalls: 0,
  toolErrors: 0,
  inputTokens: 10,
  outputTokens: 5,
  cacheReadTokens: null,
  cacheWriteTokens: null,
  reasoningTokens: null,
  costUsd: 0.01,
  costBasis: 'actual',
};

function contextWithText(finalText: string): EvalGradeContext {
  return {
    orgId: 'org-1',
    benchId: 'bench-1',
    trialId: 'trial-1',
    runId: 'run-1',
    caseId: 'case-1',
    prompt: 'prompt',
    criteria: [],
    run: { status: 'completed', finalText, stats, error: null },
    artifacts: {
      initial: { files: [], artifacts: [] },
      collected: { files: [], artifacts: [] },
    },
    workspaceDir: null,
  };
}

describe('local eval checker text criteria', () => {
  test('omitted caseSensitive defaults to case-insensitive contains', async () => {
    const criterion: EvalCriterion = {
      id: 'contains',
      kind: 'text_contains',
      value: 'hello',
      required: true,
    };
    const result = await evaluateDeclarativeCriterion(contextWithText('Say HELLO'), criterion);
    expect(result.passed).toBe(true);
    expect(result.evidence).toMatchObject({ caseSensitive: false });
  });

  test('explicit caseSensitive true remains case-sensitive', async () => {
    const criterion: EvalCriterion = {
      id: 'contains',
      kind: 'text_contains',
      value: 'hello',
      caseSensitive: true,
      required: true,
    };
    const result = await evaluateDeclarativeCriterion(contextWithText('Say HELLO'), criterion);
    expect(result.passed).toBe(false);
  });
});
