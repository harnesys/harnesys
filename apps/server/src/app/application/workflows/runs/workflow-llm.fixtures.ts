import { edge, endNode, makeSpec, startNode } from './workflow-spec.fixtures.ts';

export function translationSpec(overrides: Record<string, unknown> = {}) {
  return makeSpec({
    inputs: {
      type: 'object',
      properties: { text: { type: 'string' }, locale: { type: 'string' } },
      required: ['text', 'locale'],
    },
    nodes: [
      startNode(),
      {
        id: 'translate',
        type: 'llm',
        prompt: 'Translate "{{ inputs.text }}" to {{ inputs.locale }}',
        model: 'openrouter/chatty',
        effort: 'low',
        generation: { temperature: 0.2, topP: 0.9, seed: 3, maxTokens: 500 },
        tools: ['github__list_issues'],
        outputSchema: {
          type: 'object',
          properties: { text: { type: 'string' } },
          required: ['text'],
          additionalProperties: false,
        },
        maxToolSteps: 4,
        ...overrides,
      },
      endNode('done', { text: '{{ steps.translate.output.text }}' }),
    ],
    edges: [edge('start', 'translate'), edge('translate', 'done')],
  });
}
