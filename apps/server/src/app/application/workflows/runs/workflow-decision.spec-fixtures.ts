import type { DecisionNode, WorkflowDecisionOutput } from '@harnesys/contracts';
import { edge, endNode, makeSpec, startNode } from './workflow-spec.fixtures.ts';

export function decisionNode(overrides: Partial<DecisionNode> = {}): DecisionNode {
  return {
    id: 'judge',
    type: 'decision',
    state: 'Check the artifact',
    questions: {
      pass: { type: 'boolean', instructions: 'Is it good?' },
    },
    ...overrides,
  };
}

export function decisionSpec(
  node: DecisionNode,
  edges = [edge('start', node.id), edge(node.id, 'end')],
) {
  return makeSpec({
    inputs: { type: 'object' },
    nodes: [startNode(), node, endNode()],
    edges,
  });
}

export function fullOutput(
  overrides: Partial<WorkflowDecisionOutput> = {},
): WorkflowDecisionOutput {
  return {
    answers: {
      pass: { type: 'boolean', probability: 0.9 },
      team: { type: 'choice', choice: 'billing', probabilities: { billing: 0.8, sales: 0.2 } },
      score: { type: 'score', score: 1.5, probabilities: { '0': 0.2, '1': 0.1, '2': 0.7 } },
      box: { type: 'box', box: { top: 0.1, bottom: 0.9, left: 0.2, right: 0.8 } },
    },
    confidence: { pass: 0.9, team: 0.8, score: 0.7, box: 0.6 },
    legend: {},
    usage: { inputTokens: 12, outputTokens: 3, totalTokens: 15, cost: 0.125 },
    warnings: ['provider warning'],
    modelId: 'decider-model-id',
    model: { provider: 'openrouter', model: 'decider' },
    ...overrides,
  };
}
