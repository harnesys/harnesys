import { describe, expect, test } from 'bun:test';
import { WorkflowLlmStepError } from '../../../domain/workflow/run/workflow-llm.port.ts';
import { translationSpec } from './workflow-llm.fixtures.ts';
import { createRuntimeHarness } from './workflow-runtime.fixture.ts';
import { edge, endNode, makeSpec, startNode, WORKFLOW_ID } from './workflow-spec.fixtures.ts';

describe('workflow runtime llm node', () => {
  test('renders the prompt, passes tuning and stores structured output', async () => {
    const h = createRuntimeHarness();
    h.llmSteps.defaultOutput = {
      text: 'ignored because structured output wins',
      structured: { text: 'Hallo Welt' },
      model: { provider: 'openrouter', model: 'chatty' },
      usage: { inputTokens: 10, outputTokens: 4, totalTokens: 14, cost: 0.001 },
      toolCalls: 1,
    };
    h.registerWorkflow(WORKFLOW_ID, translationSpec());
    const run = await h.start(WORKFLOW_ID, { text: 'Hello world', locale: 'de' });
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    expect((await h.run(run.id)).outputs).toEqual({ text: 'Hallo Welt' });
    expect(h.llmSteps.requests).toHaveLength(1);
    const request = h.llmSteps.requests[0];
    expect(request?.prompt).toBe('Translate "Hello world" to de');
    expect(request?.model).toBe('openrouter/chatty');
    expect(request?.effort).toBe('low');
    expect(request?.generation).toEqual({ temperature: 0.2, topP: 0.9, seed: 3, maxTokens: 500 });
    expect(request?.tools).toEqual(['github__list_issues']);
    expect(request?.maxToolSteps).toBe(4);
    expect(request?.outputSchema).toEqual({
      type: 'object',
      properties: { text: { type: 'string' } },
      required: ['text'],
      additionalProperties: false,
    });
    expect(request?.actor).toMatchObject({ kind: 'user', id: h.actor.id });
    const step = await h.step(run.id, 'root/llm:translate');
    expect(step.status).toBe('ok');
    expect(step.output).toEqual({ text: 'Hallo Welt' });
    const record = await h.run(run.id);
    expect(record.usage.tokens).toBe(14);
    expect(record.usage.usd).toBeCloseTo(0.001);
  });

  test('returns plain text without outputSchema and fails invalid structured output', async () => {
    const h = createRuntimeHarness();
    h.llmSteps.defaultOutput = {
      text: 'Hallo Welt',
      model: { provider: 'openrouter', model: 'chatty' },
      usage: { inputTokens: 3, outputTokens: 2, totalTokens: 5 },
      toolCalls: 0,
    };
    h.registerWorkflow(
      WORKFLOW_ID,
      makeSpec({
        inputs: { type: 'object' },
        nodes: [
          startNode(),
          { id: 'translate', type: 'llm', prompt: 'Say hi', model: 'openrouter/chatty' },
          endNode('done', { text: '{{ steps.translate.output }}' }),
        ],
        edges: [edge('start', 'translate'), edge('translate', 'done')],
      }),
    );
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    expect((await h.run(run.id)).outputs).toEqual({ text: 'Hallo Welt' });

    const invalid = createRuntimeHarness();
    invalid.llmSteps.defaultOutput = {
      text: 'not an object',
      model: { provider: 'openrouter', model: 'chatty' },
      usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
      toolCalls: 0,
    };
    invalid.registerWorkflow(WORKFLOW_ID, translationSpec());
    const bad = await invalid.start(WORKFLOW_ID, { text: 'x', locale: 'de' });
    await invalid.driveUntil(async () => (await invalid.run(bad.id)).status === 'failed');
    expect((await invalid.run(bad.id)).error?.code).toBe('llm_invalid_output');
  });

  test('keeps usage and total tool-call count on a failed llm attempt', async () => {
    const h = createRuntimeHarness();
    h.llmSteps.onRun = () => {
      const error = new WorkflowLlmStepError(
        'llm_failed',
        'llm "translate" did not produce a final answer within 3 model calls; increase maxToolSteps or reduce tool use',
        { nodeId: 'translate', maxToolSteps: 3, toolCalls: 3 },
      );
      error.usage = {
        inputTokens: 100,
        outputTokens: 20,
        totalTokens: 120,
        cacheReadTokens: 5,
        cacheWriteTokens: 0,
        cost: 0.25,
      };
      throw error;
    };
    h.registerWorkflow(WORKFLOW_ID, translationSpec({ outputSchema: undefined }));
    const run = await h.start(WORKFLOW_ID, { text: 'x', locale: 'de' });
    await h.driveUntil(async () => (await h.run(run.id)).status === 'failed');
    const record = await h.run(run.id);
    expect(record.error?.code).toBe('llm_failed');
    expect(record.error?.details).toMatchObject({ maxToolSteps: 3, toolCalls: 3 });
    expect(record.usage).toMatchObject({
      tokens: 120,
      usd: 0.25,
      cacheReadTokens: 5,
    });
    const step = await h.step(run.id, 'root/llm:translate');
    expect(step.status).toBe('failed');
    const attempts = await h.steps.listAttempts(step.id);
    expect(attempts.at(-1)).toMatchObject({
      status: 'failed',
      tokens: 120,
      costUsd: 0.25,
      cacheReadTokens: 5,
    });
  });

  test('maps truncated model output to llm_truncated', async () => {
    const h = createRuntimeHarness();
    h.llmSteps.onRun = () => {
      throw new WorkflowLlmStepError(
        'llm_truncated',
        'llm "translate" output was truncated by the model output token limit (generation.maxTokens = 5)',
        { nodeId: 'translate', finishReason: 'length', maxTokens: 5 },
      );
    };
    h.registerWorkflow(WORKFLOW_ID, translationSpec({ outputSchema: undefined }));
    const run = await h.start(WORKFLOW_ID, { text: 'x', locale: 'de' });
    await h.driveUntil(async () => (await h.run(run.id)).status === 'failed');
    expect((await h.run(run.id)).error?.code).toBe('llm_truncated');
  });

  test('preflight blocks llm nodes pinned to non-chat models', async () => {
    const h = createRuntimeHarness();
    h.registerWorkflow(WORKFLOW_ID, translationSpec({ model: 'openrouter/decider' }));
    const error = await h.start(WORKFLOW_ID, { text: 'x', locale: 'de' }).then(
      () => undefined,
      (caught: unknown) => caught,
    );
    const details = (
      error as { details?: { code?: string; warnings?: Array<{ code: string; nodeId?: string }> } }
    ).details;
    expect(details?.code).toBe('validation_error');
    expect(details?.warnings).toContainEqual(
      expect.objectContaining({ code: 'llm_model_not_chat', nodeId: 'translate' }),
    );
    expect(h.llmSteps.requests).toHaveLength(0);
  });

  test('maps port errors to workflow error codes', async () => {
    const timeout = createRuntimeHarness();
    timeout.llmSteps.onRun = () => {
      throw new WorkflowLlmStepError('llm_timeout', 'llm "translate" timed out after 5000ms', {
        timeoutMs: 5000,
      });
    };
    timeout.registerWorkflow(
      WORKFLOW_ID,
      translationSpec({ timeoutMs: 5000, outputSchema: undefined }),
    );
    const timedOut = await timeout.start(WORKFLOW_ID, { text: 'x', locale: 'de' });
    await timeout.driveUntil(async () => (await timeout.run(timedOut.id)).status === 'timeout');
    expect((await timeout.run(timedOut.id)).error?.code).toBe('llm_timeout');

    const denied = createRuntimeHarness();
    denied.llmSteps.onRun = () => {
      throw new WorkflowLlmStepError('permission_denied', 'tool denied', {
        tool: 'github__list_issues',
        code: 'permission_denied',
      });
    };
    denied.registerWorkflow(WORKFLOW_ID, translationSpec({ outputSchema: undefined }));
    const failed = await denied.start(WORKFLOW_ID, { text: 'x', locale: 'de' });
    await denied.driveUntil(async () => (await denied.run(failed.id)).status === 'failed');
    expect((await denied.run(failed.id)).error?.code).toBe('permission_denied');
  });
});
