import { describe, expect, test } from 'bun:test';
import { WorkflowSpecSchema } from '@harnesys/contracts';
import { compileWorkflow } from './compile.ts';
import { buildWorkflowDryRun } from './dry-run.ts';
import { defaultFailureErrorCode, isTimeoutErrorCode } from './policies.ts';
import { isWorkflowEffectNode } from './types.ts';
import { validateWorkflowSpec } from './validate-spec.ts';

function rawLlmSpec(overrides: Record<string, unknown> = {}) {
  return {
    meta: { name: 'LLM translate' },
    inputs: {
      type: 'object',
      properties: { text: { type: 'string' } },
      required: ['text'],
    },
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'translate',
          type: 'llm',
          prompt: 'Translate: {{ inputs.text }}',
          ...overrides,
        },
        { id: 'done', type: 'end', output: { text: '{{ steps.translate.output }}' } },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'translate' },
        { id: 'e2', from: 'translate', fromHandle: 'out', to: 'done' },
      ],
    },
  };
}

function llmSpec(overrides: Record<string, unknown> = {}) {
  return WorkflowSpecSchema.parse(rawLlmSpec(overrides));
}

describe('llm node validation, estimate and failure policy', () => {
  test('validates prompt templates, output schema and forbidden tools', () => {
    expect(validateWorkflowSpec(llmSpec()).valid).toBe(true);
    const badTemplate = validateWorkflowSpec(llmSpec({ prompt: '{{ steps.nope.output }}' }));
    expect(badTemplate.valid).toBe(false);
    const badTool = validateWorkflowSpec(llmSpec({ tools: ['workflow_run', 'ask_user'] }));
    expect(badTool.valid).toBe(false);
    expect(badTool.issues.filter((issue) => issue.code === 'tool_not_allowed')).toHaveLength(2);
    const badSchema = validateWorkflowSpec(rawLlmSpec({ outputSchema: { type: 'nope' } }));
    expect(badSchema.issues.some((issue) => issue.path.includes('outputSchema'))).toBe(true);
  });

  test('estimates one step, warns on default model and marks cost unknown', () => {
    const dryRun = buildWorkflowDryRun(llmSpec({ model: 'openai/gpt-4.1-mini' }), {
      inputs: { text: 'hi' },
    });
    expect(dryRun.preflight.steps).toEqual({ kind: 'exact', value: 1 });
    expect(dryRun.preflight.costUsd).toEqual({ kind: 'unknown' });
    expect(dryRun.warnings.some((warning) => warning.code === 'cost_estimate_unknown')).toBe(true);
    expect(dryRun.warnings.some((warning) => warning.code === 'llm_model_default')).toBe(false);

    const withDefault = buildWorkflowDryRun(llmSpec(), { inputs: { text: 'hi' } });
    expect(withDefault.warnings).toContainEqual({
      code: 'llm_model_default',
      severity: 'warning',
      nodeId: 'translate',
      message: 'llm "translate" does not set model; the project default model will be used',
    });
    expect(withDefault.preflight.confirmationRequired).toBe(true);
  });

  test('compile capabilities include llm tools and usesTools', () => {
    const plan = compileWorkflow(llmSpec({ tools: ['memory_search'] }));
    expect(plan.capabilities.tools).toEqual(['memory_search']);
    expect(plan.capabilities.usesTools).toBe(true);
    const withoutTools = compileWorkflow(llmSpec());
    expect(withoutTools.capabilities.tools).toEqual([]);
    expect(withoutTools.capabilities.usesTools).toBe(false);
  });

  test('maps llm failures and timeouts', () => {
    expect(defaultFailureErrorCode('llm', 'failed')).toBe('llm_failed');
    expect(defaultFailureErrorCode('llm', 'timeout')).toBe('llm_timeout');
    expect(defaultFailureErrorCode('llm', 'invalid-output')).toBe('llm_invalid_output');
    expect(isTimeoutErrorCode('llm_timeout')).toBe(true);
    const node = llmSpec().graph.nodes.find((entry) => entry.type === 'llm');
    expect(node !== undefined && isWorkflowEffectNode(node)).toBe(true);
  });
});
