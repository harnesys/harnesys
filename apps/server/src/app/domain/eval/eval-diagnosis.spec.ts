import { describe, expect, test } from 'bun:test';
import type {
  EvalEventFrame,
  EvalFailureTaxonomy,
  EvalScoringConfig,
  EvalStreamEvent,
  EvalTrialScoreSummary,
} from '@harnesys/contracts';
import { diagnoseEvalTrial } from './eval-diagnosis.ts';
import { emptyEvalRunStats } from './eval-stats.ts';
import { summarizeEvalTrialTimeline } from './eval-timeline.ts';

const BENCH_ID = '11111111-1111-4111-8111-111111111111';
const PARTICIPANT_ID = '22222222-2222-4222-8222-222222222222';
const RUN_ID = '33333333-3333-4333-8333-333333333333';
const TRIAL_ID = '44444444-4444-4444-8444-444444444444';
const SCORING: EvalScoringConfig = {
  passRule: 'all_required',
  precedence: ['human', 'checker', 'judge'],
  judgeModelRef: null,
};
const PASSED_SCORE: EvalTrialScoreSummary = {
  passed: true,
  score: 1,
  pending: false,
  criteria: [],
};

function frame(seq: number, event: EvalStreamEvent): EvalEventFrame {
  return {
    seq,
    benchId: BENCH_ID,
    participantId: PARTICIPANT_ID,
    runId: RUN_ID,
    at: `2026-12-19T14:33:${String(seq).padStart(2, '0')}Z`,
    event,
    runStats: emptyEvalRunStats(),
  };
}

function usage(seq: number, inputTokens: number, cacheReadTokens = 0): EvalEventFrame {
  return frame(seq, {
    type: 'usage',
    inputTokens,
    outputTokens: 100,
    cacheReadTokens,
    cacheWriteTokens: 0,
    reasoningTokens: 0,
    costUsd: 0.001,
    costBasis: 'notional',
  });
}

function toolStarted(
  seq: number,
  toolCallId: string,
  name: string,
  input?: unknown,
): EvalEventFrame {
  return frame(seq, {
    type: 'tool.started',
    toolCallId,
    name,
    ...(input === undefined ? {} : { input }),
  });
}

function taxonomyOf(events: EvalEventFrame[], score = PASSED_SCORE): EvalFailureTaxonomy[] {
  return diagnoseEvalTrial({
    trial: {
      orgId: 'org-1',
      id: TRIAL_ID,
      benchId: BENCH_ID,
      participantId: PARTICIPANT_ID,
      caseId: 'case-1',
      repeatIndex: 1,
      createdAt: '2026-12-19T14:33:00.000Z',
    },
    run: null,
    score,
    artifacts: [],
    events,
    caseDefinition: null,
    scoring: SCORING,
  }).taxonomy.map((entry) => entry.code);
}

describe('eval diagnosis tool loop', () => {
  test('ignores parallel calls and duplicate started updates within one model step', () => {
    const events = [
      toolStarted(1, 'call-a', 'read_file'),
      toolStarted(2, 'call-b', 'read_file'),
      toolStarted(3, 'call-c', 'read_file'),
      toolStarted(4, 'call-a', 'read_file', { path: 'package.json' }),
      toolStarted(5, 'call-b', 'read_file', { path: 'src/sum.js' }),
      toolStarted(6, 'call-c', 'read_file', { path: 'sum.test.js' }),
      usage(7, 38_000),
    ];
    expect(taxonomyOf(events)).not.toContain('tool_loop');
    expect(summarizeEvalTrialTimeline(events).toolCalls).toBe(3);
  });

  test('flags the same tool call repeated across three model steps', () => {
    const events = [
      toolStarted(1, 'call-1', 'read_file', { path: 'src/sum.js' }),
      usage(2, 1_000),
      toolStarted(3, 'call-2', 'read_file', { path: 'src/sum.js' }),
      usage(4, 1_100),
      toolStarted(5, 'call-3', 'read_file', { path: 'src/sum.js' }),
      usage(6, 1_200),
    ];
    expect(taxonomyOf(events)).toContain('tool_loop');
  });

  test('does not flag distinct calls across steps', () => {
    const events = [
      toolStarted(1, 'call-1', 'read_file', { path: 'a.js' }),
      usage(2, 1_000),
      toolStarted(3, 'call-2', 'read_file', { path: 'b.js' }),
      usage(4, 1_100),
      toolStarted(5, 'call-3', 'read_file', { path: 'c.js' }),
      usage(6, 1_200),
    ];
    expect(taxonomyOf(events)).not.toContain('tool_loop');
  });
});

describe('eval diagnosis context blowup', () => {
  test('does not flag normal small token counts or cache-read split', () => {
    expect(taxonomyOf([usage(1, 160), usage(2, 3_803), usage(3, 445)])).not.toContain(
      'context_blowup',
    );
    expect(
      taxonomyOf([usage(1, 160, 6_500), usage(2, 445, 7_000), usage(3, 294, 7_400)]),
    ).not.toContain('context_blowup');
  });

  test('flags substantial fourfold context growth', () => {
    expect(taxonomyOf([usage(1, 8_000), usage(2, 36_000)])).toContain('context_blowup');
  });

  test('treats inputTokens as inclusive and does not add cache tokens twice', () => {
    expect(taxonomyOf([usage(1, 10_000, 10_000), usage(2, 35_000, 50_000)])).not.toContain(
      'context_blowup',
    );
  });

  test('does not flag high but stable context', () => {
    expect(taxonomyOf([usage(1, 38_000), usage(2, 40_100)])).not.toContain('context_blowup');
  });
});
