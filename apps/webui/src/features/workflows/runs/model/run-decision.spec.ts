import { describe, expect, test } from 'bun:test';
import type { DecisionNode, WorkflowDecisionOutput, WorkflowSpec } from '@harnesys/contracts';
import {
  buildDecisionAnswerViews,
  buildDecisionTimelineSummary,
  decisionModelLabel,
  decisionPercent,
  formatDecisionModelRef,
  formatDecisionProbability,
  formatDecisionScore,
  formatDecisionUsage,
  parseDecisionOutput,
} from './run-decision';
import { makeSpec, makeStep } from './run-test-fixtures';
import { buildRunTimeline } from './run-timeline';

const DECISION_NODE: DecisionNode = {
  id: 'judge',
  type: 'decision',
  state: 'Check the artifact',
  images: ['data:image/png;base64,iVBORw0KGgo='],
  questions: {
    pass: {
      type: 'boolean',
      instructions: 'Does it pass?',
      criteria: { true: 'No blocking issues', false: 'Blocking issue found' },
    },
    route: {
      type: 'choice',
      instructions: 'Who owns it?',
      criteria: { backend: 'Backend team', ui: 'UI team', infra: 'Infra team' },
    },
    risk: {
      type: 'score',
      instructions: 'How risky?',
      criteria: ['low', 'medium', 'high'],
    },
    box: { type: 'box', instructions: 'Where?' },
  },
};

const OUTPUT: WorkflowDecisionOutput = {
  answers: {
    pass: { type: 'boolean', probability: 0.883 },
    route: {
      type: 'choice',
      choice: 'ui',
      probabilities: { backend: 0.2, ui: 0.72, infra: 0.08 },
    },
    risk: {
      type: 'score',
      score: 2.3,
      probabilities: { '2': 0.7, '0': 0.1, '1': 0.2 },
    },
    box: { type: 'box', box: { top: 0.1, bottom: 0.2, left: 0.3, right: 0.4 } },
  },
  confidence: { pass: 0.9, route: 0.8, risk: 0.7, box: 0.6 },
  legend: { route: { ui: 'Frontend owner' }, risk: { '0': 'low', '1': 'medium', '2': 'high' } },
  usage: { inputTokens: 12, outputTokens: 3, totalTokens: 15, cost: 0.001 },
  warnings: ['Low confidence on risk'],
  modelId: 'perplexity/pplx-decider',
  model: { provider: 'openrouter', model: 'perplexity/pplx-decider' },
};

describe('decision formatting', () => {
  test('formats probabilities, scores, model refs and usage', () => {
    expect(formatDecisionProbability(0.883)).toBe('88%');
    expect(formatDecisionProbability(1)).toBe('100%');
    expect(formatDecisionProbability(0)).toBe('0%');
    expect(formatDecisionProbability(-1)).toBe('0%');
    expect(formatDecisionProbability(2)).toBe('100%');
    expect(formatDecisionProbability(Number.NaN)).toBe('0%');
    expect(decisionPercent(0.005)).toBe(1);
    expect(formatDecisionScore(2.3)).toBe('2.3');
    expect(formatDecisionScore(2.345)).toBe('2.35');
    expect(formatDecisionScore(1)).toBe('1');
    expect(formatDecisionScore(Number.NaN)).toBe('—');
    expect(formatDecisionModelRef({ provider: 'openrouter', model: 'decider' })).toBe(
      'openrouter/decider',
    );
    expect(formatDecisionUsage(OUTPUT.usage)).toBe('15 tokens · $0.0010');
    expect(formatDecisionUsage({ inputTokens: 10, outputTokens: 5 })).toBe('15 tokens');
    expect(formatDecisionUsage({ cost: 0.125 })).toBe('$0.125');
    expect(formatDecisionUsage({})).toBeNull();
    expect(formatDecisionUsage(undefined)).toBeNull();
  });

  test('resolves model label from output, node or org default', () => {
    expect(decisionModelLabel(DECISION_NODE, OUTPUT)).toBe('openrouter/perplexity/pplx-decider');
    expect(
      decisionModelLabel(
        { ...DECISION_NODE, model: { provider: 'openai', model: 'gpt-decider' } },
        { ...OUTPUT, model: undefined },
      ),
    ).toBe('openai/gpt-decider');
    expect(decisionModelLabel(DECISION_NODE)).toBe('Org decision model');
  });
});

describe('decision output parsing', () => {
  test('handles missing, valid and invalid output', () => {
    expect(parseDecisionOutput(null).state).toBe('empty');
    expect(parseDecisionOutput(undefined).state).toBe('empty');

    const ok = parseDecisionOutput(OUTPUT);
    expect(ok.state).toBe('ok');

    const invalidRaw = { answers: { pass: { type: 'boolean', probability: 2 } } };
    const invalid = parseDecisionOutput(invalidRaw);
    expect(invalid.state).toBe('invalid');
    if (invalid.state === 'invalid') {
      expect(invalid.raw).toBe(invalidRaw);
    }
  });
});

describe('decision answer views', () => {
  test('builds boolean, choice, score and box views with confidence and legend', () => {
    const views = buildDecisionAnswerViews(DECISION_NODE, OUTPUT);
    expect(views.map((view) => view.qid)).toEqual(['pass', 'route', 'risk', 'box']);

    const bool = views[0];
    expect(bool?.kind).toBe('boolean');
    expect(bool?.confidenceLabel).toBe('90%');
    if (bool?.kind === 'boolean') {
      expect(bool.percentLabel).toBe('88%');
      expect(bool.percent).toBe(88);
    }

    const choice = views[1];
    expect(choice?.kind).toBe('choice');
    if (choice?.kind === 'choice') {
      expect(choice.choiceKey).toBe('ui');
      expect(choice.choiceLabel).toBe('Frontend owner');
      expect(choice.selectedProbabilityLabel).toBe('72%');
      expect(choice.probabilities.map((row) => row.key)).toEqual(['ui', 'backend', 'infra']);
      expect(choice.probabilities.map((row) => row.percentLabel)).toEqual(['72%', '20%', '8%']);
      expect(choice.probabilities[0]?.label).toBe('Frontend owner');
      expect(choice.probabilities[1]?.label).toBe('backend');
    }

    const score = views[2];
    expect(score?.kind).toBe('score');
    if (score?.kind === 'score') {
      expect(score.scoreLabel).toBe('2.3');
      expect(score.probabilities.map((row) => row.key)).toEqual(['0', '1', '2']);
      expect(score.probabilities.map((row) => row.label)).toEqual(['low', 'medium', 'high']);
      expect(score.probabilities.map((row) => row.percentLabel)).toEqual(['10%', '20%', '70%']);
    }

    const box = views[3];
    expect(box?.kind).toBe('box');
    if (box?.kind === 'box') {
      expect(box.parts.map((part) => `${part.key} ${part.percentLabel}`)).toEqual([
        'top 10%',
        'bottom 20%',
        'left 30%',
        'right 40%',
      ]);
    }
  });

  test('shows missing answers and extra answer keys', () => {
    const sparse: WorkflowDecisionOutput = {
      ...OUTPUT,
      answers: {
        pass: { type: 'boolean', probability: 0.2 },
        extra: { type: 'choice', choice: 'a' },
      },
      confidence: { pass: 0.5, extra: 0.6 },
      legend: {},
    };
    const views = buildDecisionAnswerViews(DECISION_NODE, sparse);
    expect(views.map((view) => `${view.qid}:${view.kind}`)).toEqual([
      'pass:boolean',
      'route:missing',
      'risk:missing',
      'box:missing',
      'extra:choice',
    ]);
    const extra = views.find((view) => view.qid === 'extra');
    expect(extra?.question).toBeNull();
    expect(extra?.questionType).toBe('choice');
    if (extra?.kind === 'choice') {
      expect(extra.choiceLabel).toBe('a');
      expect(extra.probabilities).toEqual([]);
    }
  });

  test('summary lines cover all answer kinds and warnings', () => {
    const summary = buildDecisionTimelineSummary(DECISION_NODE, OUTPUT);
    expect(summary.modelLabel).toBe('openrouter/perplexity/pplx-decider');
    expect(summary.usageLine).toBe('15 tokens · $0.0010');
    expect(summary.answerLines).toEqual(['pass: 88%', 'route: ui (80%)', 'risk: 2.3', 'box: box']);
    expect(summary.warningCount).toBe(1);
    expect(summary.warnings).toEqual(['Low confidence on risk']);
  });

  test('timeline entry carries decisionSummary only for valid decision output', () => {
    const spec: WorkflowSpec = {
      ...makeSpec(),
      graph: {
        nodes: [{ id: 'start', type: 'start' }, DECISION_NODE, { id: 'done', type: 'end' }],
        edges: [
          { id: 'e-start', from: 'start', fromHandle: 'out', to: 'judge' },
          { id: 'e-done', from: 'judge', fromHandle: 'out', to: 'done' },
        ],
      },
    };
    const okStep = makeStep({
      nodeId: 'judge',
      nodeType: 'decision',
      pathKey: 'root/decision:judge',
      status: 'ok',
      output: OUTPUT,
    });
    const pendingStep = makeStep({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      nodeId: 'judge',
      nodeType: 'decision',
      pathKey: 'root/decision:judge[1]',
      status: 'running',
      output: null,
    });
    const entries = buildRunTimeline(spec, [okStep, pendingStep], 0);
    const okEntry = entries.find((entry) => entry.stepId === okStep.id);
    expect(okEntry?.label).toBe('judge');
    expect(okEntry?.decisionSummary?.answerLines).toEqual([
      'pass: 88%',
      'route: ui (80%)',
      'risk: 2.3',
      'box: box',
    ]);
    const pendingEntry = entries.find((entry) => entry.stepId === pendingStep.id);
    expect(pendingEntry?.decisionSummary).toBeNull();
  });
});
