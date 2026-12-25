import { describe, expect, test } from 'bun:test';
import { WORKFLOW_NODE_TYPES } from './workflows-common.ts';
import { WorkflowNodeSchema } from './workflows-graph.ts';
import { LlmNodeSchema } from './workflows-steps.ts';

describe('llm node contract', () => {
  test('is a workflow node type and validates a full node', () => {
    expect(WORKFLOW_NODE_TYPES).toContain('llm');
    const node = {
      id: 'translate',
      type: 'llm',
      prompt: 'Translate {{ inputs.text }} to {{ inputs.locale }}',
      model: 'openai/gpt-4.1-mini',
      effort: 'low',
      generation: {
        temperature: 0.2,
        topP: 0.9,
        seed: 7,
        maxTokens: 800,
      },
      tools: ['github__list_issues'],
      outputSchema: {
        type: 'object',
        properties: { text: { type: 'string' } },
        required: ['text'],
        additionalProperties: false,
      },
      maxToolSteps: 6,
    };
    expect(LlmNodeSchema.safeParse(node).success).toBe(true);
    expect(WorkflowNodeSchema.safeParse(node).success).toBe(true);
  });

  test('allows prompt-only defaults and rejects unknown fields', () => {
    expect(LlmNodeSchema.safeParse({ id: 'draft', type: 'llm', prompt: 'Draft it' }).success).toBe(
      true,
    );
    expect(
      LlmNodeSchema.safeParse({ id: 'draft', type: 'llm', prompt: 'Draft it', temperature: 1 })
        .success,
    ).toBe(false);
    expect(LlmNodeSchema.safeParse({ id: 'draft', type: 'llm', prompt: '' }).success).toBe(false);
  });
});
