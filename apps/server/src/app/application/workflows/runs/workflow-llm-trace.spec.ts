import { describe, expect, test } from 'bun:test';
import { translationSpec } from './workflow-llm.fixtures.ts';
import { createRuntimeHarness } from './workflow-runtime.fixture.ts';
import { WORKFLOW_ID } from './workflow-spec.fixtures.ts';

describe('workflow runtime llm trace observability', () => {
  test('records llm trace events and exposes the llm execution timeline', async () => {
    const h = createRuntimeHarness();
    h.llmSteps.onRun = async (request) => {
      const target = {
        pathKey: request.pathKey,
        nodeId: request.nodeId,
        attempt: request.attempt,
        callIndex: 0,
        model: { provider: 'openrouter', model: 'chatty' },
        startedAt: '2026-01-01T00:00:00.000Z',
      };
      await request.onTrace?.({ type: 'llm.call.started', payload: target });
      await request.onTrace?.({
        type: 'llm.call.completed',
        payload: {
          ...target,
          status: 'completed',
          finishReason: 'tool-calls',
          text: null,
          reasoning: null,
          error: null,
          durationMs: 120,
          usage: {
            inputTokens: 10,
            outputTokens: 2,
            totalTokens: 12,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            reasoningTokens: 0,
          },
          toolCallCount: 1,
        },
      });
      const toolBase = {
        pathKey: request.pathKey,
        nodeId: request.nodeId,
        attempt: request.attempt,
        callIndex: 0,
        toolCallId: 'tc-1',
        name: 'memory_read',
        input: { action: 'search', query: 'hello' },
        startedAt: '2026-01-01T00:00:00.100Z',
      };
      await request.onTrace?.({ type: 'llm.tool_call.started', payload: toolBase });
      await request.onTrace?.({
        type: 'llm.tool_call.completed',
        payload: {
          ...toolBase,
          status: 'completed',
          output: { hits: ['yes'] },
          error: null,
          durationMs: 35,
        },
      });
      const second = { ...target, callIndex: 1, startedAt: '2026-01-01T00:00:00.200Z' };
      await request.onTrace?.({ type: 'llm.call.started', payload: second });
      await request.onTrace?.({
        type: 'llm.call.completed',
        payload: {
          ...second,
          status: 'completed',
          finishReason: 'stop',
          text: 'Hallo Welt',
          reasoning: null,
          error: null,
          durationMs: 80,
          usage: {
            inputTokens: 12,
            outputTokens: 3,
            totalTokens: 15,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            reasoningTokens: 0,
          },
          toolCallCount: 0,
        },
      });
      return {
        text: 'Hallo Welt',
        structured: { text: 'Hallo Welt' },
        model: { provider: 'openrouter', model: 'chatty' },
        usage: { inputTokens: 22, outputTokens: 5, totalTokens: 27, cost: 0.002 },
        toolCalls: 1,
      };
    };
    h.registerWorkflow(WORKFLOW_ID, translationSpec());
    const run = await h.start(WORKFLOW_ID, { text: 'Hello world', locale: 'de' });
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    const events = await h.runEvents(run.id);
    expect(
      events.filter((event) => event.type.startsWith('llm.')).map((event) => event.type),
    ).toEqual([
      'llm.call.started',
      'llm.call.completed',
      'llm.tool_call.started',
      'llm.tool_call.completed',
      'llm.call.started',
      'llm.call.completed',
    ]);
    const execution = await h.getLlmStepExecution.execute({
      orgId: h.orgId,
      runId: run.id,
      pathKey: 'root/llm:translate',
      attempt: 1,
    });
    expect(execution.prompt).toBe('Translate "Hello world" to de');
    expect(execution.finalText).toBe('Hallo Welt');
    expect(execution.model).toEqual({ provider: 'openrouter', model: 'chatty', effort: 'low' });
    expect(execution.usage).toEqual({
      modelCalls: 2,
      inputTokens: 22,
      outputTokens: 5,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      costUsd: 0.002,
    });
    expect(execution.llmCalls).toHaveLength(2);
    expect(execution.llmCalls[0]).toMatchObject({
      index: 0,
      status: 'completed',
      finishReason: 'tool-calls',
      promptTokens: 10,
      outputTokens: 2,
      durationMs: 120,
    });
    expect(execution.llmCalls[1]).toMatchObject({
      index: 1,
      status: 'completed',
      finishReason: 'stop',
      text: 'Hallo Welt',
      promptTokens: 12,
      outputTokens: 3,
    });
    expect(execution.toolCalls).toHaveLength(1);
    expect(execution.toolCalls[0]).toMatchObject({
      toolCallId: 'tc-1',
      name: 'memory_read',
      status: 'completed',
      callIndex: 0,
      input: { action: 'search', query: 'hello' },
      output: { hits: ['yes'] },
      durationMs: 35,
    });
    const status = await h.getRun.execute({ orgId: h.orgId, runId: run.id });
    const step = status.steps.find((entry) => entry.pathKey === 'root/llm:translate');
    expect(step?.llmTrace).toMatchObject({
      modelCallCount: 2,
      toolCallCount: 1,
    });
    expect(step?.llmTrace?.llmCalls.map((call) => call.index)).toEqual([0, 1]);
    expect(step?.llmTrace?.toolCalls[0]).toMatchObject({
      toolCallId: 'tc-1',
      name: 'memory_read',
      status: 'completed',
      callIndex: 0,
    });
    expect(step?.attempts?.[0]?.llmTrace).toEqual(step?.llmTrace);
  });
});
