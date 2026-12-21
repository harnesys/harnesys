import { describe, expect, test } from 'bun:test';
import type { DecisionNode } from '@harnesys/contracts';
import { nodeDefinitionFacts } from './run-inspector-facts';

const NODE: DecisionNode = {
  id: 'judge',
  type: 'decision',
  state: { summary: '{{ inputs.summary }}', count: 2 },
  images: ['{{ inputs.screenshot }}', 'data:image/png;base64,iVBORw0KGgo='],
  questions: {
    pass: {
      type: 'boolean',
      instructions: 'Does it pass?',
      criteria: { true: 'No issues', false: 'Issues found' },
    },
    route: {
      type: 'choice',
      instructions: 'Pick owner',
      criteria: { backend: 'Backend team', ui: 'UI team' },
    },
    risk: { type: 'score', instructions: 'Risk?', criteria: ['low', 'high'] },
    box: { type: 'box', instructions: 'Where?' },
  },
};

function fact(node: DecisionNode, label: string): string | undefined {
  return nodeDefinitionFacts(node).find((entry) => entry.label === label)?.value;
}

describe('decision definition facts', () => {
  test('shows default model, state, readable questions and image templates', () => {
    expect(fact(NODE, 'Model')).toBe('Org decision model (default)');
    expect(fact(NODE, 'State')).toContain('"summary": "{{ inputs.summary }}"');
    const questions = fact(NODE, 'Questions') ?? '';
    expect(questions).toContain('pass (boolean) — Does it pass?');
    expect(questions).toContain('true: No issues / false: Issues found');
    expect(questions).toContain('route (choice) — Pick owner');
    expect(questions).toContain('backend: Backend team');
    expect(questions).toContain('risk (score) — Risk?');
    expect(questions).toContain('0: low, 1: high');
    expect(questions).toContain('box (box) — Where?');
    const images = fact(NODE, 'Images') ?? '';
    expect(images).toContain('2 images');
    expect(images).toContain('{{ inputs.screenshot }}');
    expect(images).toContain('data:image/png;base64');
  });

  test('shows explicit model coordinates and clips very long state', () => {
    const node: DecisionNode = {
      ...NODE,
      state: 'x'.repeat(5000),
      model: { provider: 'openrouter', model: 'decider' },
      images: undefined,
    };
    expect(fact(node, 'Model')).toBe('openrouter/decider');
    expect(fact(node, 'State')).toContain('more characters');
    expect(fact(node, 'Images')).toBeUndefined();
  });
});
