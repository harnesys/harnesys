import { describe, expect, test } from 'bun:test';
import {
  WORKFLOW_DECISION_MAX_IMAGES,
  WORKFLOW_DECISION_MAX_QUESTIONS,
} from './workflows-common.ts';
import {
  DecisionNodeSchema,
  type DecisionNode,
  WorkflowDecisionOutputSchema,
  WorkflowSpecSchema,
} from './workflows.ts';

const PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgo=';
const JPEG_DATA_URL = 'data:image/jpeg;base64,/9j/4AAQ';

function questionSet(count: number): Record<string, unknown> {
  return Object.fromEntries(
    Array.from({ length: count }, (_, index) => [
      `q_${index}`,
      { type: 'boolean', instructions: `Question ${index}?` },
    ]),
  );
}

function decisionNode(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'judge',
    type: 'decision',
    state: 'Check the artifact',
    questions: {
      isGood: { type: 'boolean', instructions: 'Is it good?', criteria: { true: 'Good' } },
    },
    ...overrides,
  };
}

function specWithDecision(node: Record<string, unknown>) {
  return {
    meta: { name: 'Decision' },
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        node,
        { id: 'done', type: 'end' },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: node.id },
        { id: 'e2', from: node.id, fromHandle: 'out', to: 'done' },
      ],
    },
  };
}

describe('decision node contract', () => {
  test('matches the decision API question and image limits', () => {
    expect(WORKFLOW_DECISION_MAX_QUESTIONS).toBe(16);
    expect(WORKFLOW_DECISION_MAX_IMAGES).toBe(16);
  });

  test('accepts all four question types, text state, model coordinates and images', () => {
    const node = decisionNode({
      state: { summary: '{{ inputs.summary }}', nested: { value: '{{ steps.prev.output }}' } },
      images: [PNG_DATA_URL],
      model: { provider: 'openrouter', model: 'perplexity/pplx-decider' },
      questions: {
        pass: {
          type: 'boolean',
          instructions: 'Does the change pass review?',
          criteria: { true: 'No blocking issues', false: 'Blocking issue found' },
        },
        route: {
          type: 'choice',
          instructions: 'Choose the owner',
          criteria: {
            backend: 'Touches {{ inputs.path }}',
            'front-end': 'Touches UI',
            'infra.v2': 'Touches infrastructure',
          },
        },
        risk: {
          type: 'score',
          instructions: 'Rate the risk',
          criteria: ['low', 'medium', 'high'],
        },
        location: {
          type: 'box',
          instructions: 'Where is the defect?',
        },
      },
    });
    const parsed = WorkflowSpecSchema.parse(specWithDecision(node));
    const step = parsed.graph.nodes.find((entry) => entry.id === 'judge') as DecisionNode;
    expect(step.type).toBe('decision');
    expect(step.type === 'decision' && step.questions.pass?.type).toBe('boolean');
    expect(step.type === 'decision' && step.questions.route?.type).toBe('choice');
    expect(step.type === 'decision' && step.questions.risk?.type).toBe('score');
    expect(step.type === 'decision' && step.questions.location?.type).toBe('box');
    expect(step.type === 'decision' && step.images).toEqual([PNG_DATA_URL]);
    expect(step.type === 'decision' && step.model).toEqual({
      provider: 'openrouter',
      model: 'perplexity/pplx-decider',
    });
  });

  test('accepts templates in state, images, instructions and criteria; 16 questions and images', () => {
    const node = decisionNode({
      state: { text: '{{ inputs.text }}', list: ['{{ steps.plan.output.summary }}', 1] },
      images: Array.from({ length: WORKFLOW_DECISION_MAX_IMAGES }, () => '{{ inputs.screenshot }}'),
      questions: questionSet(WORKFLOW_DECISION_MAX_QUESTIONS),
    });
    expect(DecisionNodeSchema.safeParse(node).success).toBe(true);
    expect(WorkflowSpecSchema.safeParse(specWithDecision(node)).success).toBe(true);

    const templated = decisionNode({
      images: [JPEG_DATA_URL],
      state: 'Judge {{ inputs.artifact }}',
      questions: {
        flag: {
          type: 'boolean',
          instructions: 'Check {{ inputs.target }}',
          criteria: { true: 'Matches {{ inputs.expected }}', false: 'Does not match' },
        },
        pick: {
          type: 'choice',
          instructions: 'Pick for {{ inputs.target }}',
          criteria: { a: 'Use {{ inputs.a }}', b: 'Use {{ inputs.b }}' },
        },
        rank: {
          type: 'score',
          instructions: 'Rank {{ inputs.target }}',
          criteria: ['Low {{ inputs.min }}', 'High {{ inputs.max }}'],
        },
      },
    });
    expect(DecisionNodeSchema.safeParse(templated).success).toBe(true);
  });

  test('rejects empty questions and more than 16 questions', () => {
    expect(DecisionNodeSchema.safeParse(decisionNode({ questions: {} })).success).toBe(false);
    const tooMany = decisionNode({
      questions: questionSet(WORKFLOW_DECISION_MAX_QUESTIONS + 1),
    });
    const result = DecisionNodeSchema.safeParse(tooMany);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.message.includes('at most 16'))).toBe(true);
    }
  });

  test('rejects invalid question ids and duplicate options are impossible in a record', () => {
    for (const id of ['1question', 'has space', 'a.b', 'a'.repeat(65), '']) {
      const node = decisionNode({
        questions: { [id]: { type: 'boolean', instructions: 'Q?' } },
      });
      expect(DecisionNodeSchema.safeParse(node).success).toBe(false);
    }
    const node = decisionNode({ questions: questionSet(1) });
    expect(DecisionNodeSchema.safeParse(node).success).toBe(true);
  });

  test('rejects empty instructions, empty criteria and oversized criteria', () => {
    const invalidQuestions: Array<Record<string, unknown>> = [
      { q: { type: 'boolean', instructions: '   ' } },
      { q: { type: 'boolean', instructions: 'x'.repeat(4001) } },
      { q: { type: 'boolean', instructions: 'Q?', criteria: {} } },
      { q: { type: 'boolean', instructions: 'Q?', criteria: { true: '   ' } } },
      { q: { type: 'boolean', instructions: 'Q?', criteria: { true: 'ok', maybe: 'extra' } } },
      { q: { type: 'choice', instructions: 'Q?', criteria: {} } },
      { q: { type: 'choice', instructions: 'Q?', criteria: { a: '   ' } } },
      { q: { type: 'choice', instructions: 'Q?', criteria: { '-bad': 'desc' } } },
      { q: { type: 'choice', instructions: 'Q?', criteria: { 'a.b-c_1': 'x'.repeat(2001) } } },
      {
        q: {
          type: 'choice',
          instructions: 'Q?',
          criteria: Object.fromEntries(
            Array.from({ length: 51 }, (_, index) => [`o${index}`, 'desc']),
          ),
        },
      },
      { q: { type: 'score', instructions: 'Q?', criteria: [] } },
      { q: { type: 'score', instructions: 'Q?', criteria: ['   '] } },
      { q: { type: 'score', instructions: 'Q?', criteria: Array.from({ length: 51 }, () => 'x') } },
      { q: { type: 'box', instructions: 'Q?', criteria: {} } },
      { q: { type: 'box' } },
      { q: { type: 'unknown', instructions: 'Q?' } },
      { q: { type: 'boolean', instructions: 'Q?', extra: true } },
    ];
    for (const questions of invalidQuestions) {
      expect(DecisionNodeSchema.safeParse(decisionNode({ questions })).success).toBe(false);
    }
  });

  test('box questions require exactly one image; other questions allow 0..16 images', () => {
    const box = {
      locate: { type: 'box', instructions: 'Find the defect' },
    };
    const noImages = DecisionNodeSchema.safeParse(decisionNode({ questions: box }));
    expect(noImages.success).toBe(false);
    if (!noImages.success) {
      expect(noImages.error.issues.some((issue) => issue.message.includes('exactly one image'))).toBe(
        true,
      );
    }
    expect(
      DecisionNodeSchema.safeParse(
        decisionNode({ questions: box, images: [PNG_DATA_URL, JPEG_DATA_URL] }),
      ).success,
    ).toBe(false);
    expect(
      DecisionNodeSchema.safeParse(decisionNode({ questions: box, images: [] })).success,
    ).toBe(false);
    expect(
      DecisionNodeSchema.safeParse(decisionNode({ questions: box, images: [PNG_DATA_URL] })).success,
    ).toBe(true);

    expect(DecisionNodeSchema.safeParse(decisionNode({ images: [] })).success).toBe(true);
    expect(
      DecisionNodeSchema.safeParse(
        decisionNode({
          images: Array.from({ length: WORKFLOW_DECISION_MAX_IMAGES }, () => PNG_DATA_URL),
        }),
      ).success,
    ).toBe(true);
    expect(
      DecisionNodeSchema.safeParse(
        decisionNode({
          images: Array.from({ length: WORKFLOW_DECISION_MAX_IMAGES + 1 }, () => PNG_DATA_URL),
        }),
      ).success,
    ).toBe(false);
  });

  test('validates image data URLs and rejects non-png/jpeg or malformed values', () => {
    for (const image of [
      'not a data url',
      'data:image/gif;base64,AAAA',
      'data:image/png,AAAA',
      'data:image/png;base64,',
      'data:text/plain;base64,AAAA',
    ]) {
      expect(DecisionNodeSchema.safeParse(decisionNode({ images: [image] })).success).toBe(false);
    }
    expect(
      DecisionNodeSchema.safeParse(
        decisionNode({ images: ['data:image/png;base64,{{ steps.shot.output }}'] }),
      ).success,
    ).toBe(true);
  });

  test('accepts string or non-empty object state and rejects empty/invalid state', () => {
    expect(DecisionNodeSchema.safeParse(decisionNode({ state: 'text' })).success).toBe(true);
    expect(DecisionNodeSchema.safeParse(decisionNode({ state: { a: 1, b: [true, null] } })).success).toBe(
      true,
    );
    for (const state of ['', '   ', 'x'.repeat(100_001), {}, 123, ['a'], null]) {
      expect(DecisionNodeSchema.safeParse(decisionNode({ state })).success).toBe(false);
    }
  });

  test('model must be explicit provider+model coordinates without extra fields', () => {
    expect(
      DecisionNodeSchema.safeParse(
        decisionNode({ model: { provider: 'openrouter', model: 'decider' } }),
      ).success,
    ).toBe(true);
    for (const model of [
      { provider: 'openrouter' },
      { model: 'decider' },
      { provider: ' ', model: 'decider' },
      { provider: 'openrouter', model: ' ' },
      { provider: 'openrouter', model: 'decider', extra: true },
      'openrouter/decider',
    ]) {
      expect(DecisionNodeSchema.safeParse(decisionNode({ model })).success).toBe(false);
    }
  });

  test('decision node uses leaf handles out and error and supports base policy fields', () => {
    const node = decisionNode({
      retry: { maxAttempts: 2, backoffMs: 100, retryOn: ['failed', 'timeout'] },
      timeoutMs: 60_000,
      onError: 'error-edge',
      phase: 'review',
    });
    const parsed = WorkflowSpecSchema.parse({
      meta: { name: 'Decision' },
      phases: [{ id: 'review', title: 'Review' }],
      graph: {
        nodes: [
          { id: 'start', type: 'start' },
          node,
          { id: 'done', type: 'end' },
          { id: 'failed', type: 'end' },
        ],
        edges: [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'judge' },
          { id: 'e2', from: 'judge', fromHandle: 'out', to: 'done' },
          { id: 'e3', from: 'judge', fromHandle: 'error', to: 'failed' },
        ],
      },
    });
    const step = parsed.graph.nodes.find((entry) => entry.id === 'judge');
    expect(step?.type).toBe('decision');
    expect(step?.timeoutMs).toBe(60_000);
    expect(step?.onError).toBe('error-edge');
  });

  test('validates normalized decision output schema', () => {
    const output = {
      answers: {
        pass: { type: 'boolean', probability: 0.92 },
        route: { type: 'choice', choice: 'backend', probabilities: { backend: 0.8, ui: 0.2 } },
        risk: { type: 'score', score: 1.2, probabilities: { '0': 0.1, '1': 0.6, '2': 0.3 } },
        location: { type: 'box', box: { top: 0.1, bottom: 0.2, left: 0.3, right: 0.4 } },
      },
      confidence: { pass: 0.9, route: 0.8, risk: 0.7, location: 0.6 },
      legend: { risk: { '0': 'low', '1': 'medium', '2': 'high' } },
      usage: { inputTokens: 12, outputTokens: 3, totalTokens: 15, cost: 0.001 },
      warnings: [],
      modelId: 'perplexity/pplx-decider',
      model: { provider: 'openrouter', model: 'perplexity/pplx-decider' },
    };
    expect(WorkflowDecisionOutputSchema.safeParse(output).success).toBe(true);
    expect(
      WorkflowDecisionOutputSchema.safeParse({
        ...output,
        answers: { pass: { type: 'boolean', probability: 2 } },
      }).success,
    ).toBe(false);
    expect(
      WorkflowDecisionOutputSchema.safeParse({
        ...output,
        answers: { location: { type: 'box', box: { top: 0.2 } } },
      }).success,
    ).toBe(false);
    expect(
      WorkflowDecisionOutputSchema.safeParse({ ...output, extra: true }).success,
    ).toBe(false);
  });
});
