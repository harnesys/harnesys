import { describe, expect, test } from 'bun:test';
import { extractLastUserText, legacyResumePayload } from './ag-ui.input.ts';
import { createAgUiMapper } from './ag-ui.mapper.ts';
import { AgUiRunAgentInputSchema } from './ag-ui.types.ts';

describe('AG-UI session event mapper', () => {
  test('maps text deltas, tool usage, and completion into one assistant message', () => {
    const mapper = createAgUiMapper({ threadId: 't1', runId: 'r1' });
    expect(mapper.start()).toEqual([
      { type: 'RUN_STARTED', threadId: 't1', runId: 'r1', protocolVersion: '1.0' },
    ]);
    expect(mapper.map({ type: 'run.started', attempt: 1 })).toEqual([]);
    expect(mapper.map({ type: 'text-delta', text: 'Hel' })).toEqual([
      { type: 'TEXT_MESSAGE_START', messageId: 'r1:msg:1', role: 'assistant' },
      { type: 'TEXT_MESSAGE_CONTENT', messageId: 'r1:msg:1', delta: 'Hel' },
    ]);
    expect(mapper.map({ type: 'text-delta', text: 'lo' })).toEqual([
      { type: 'TEXT_MESSAGE_CONTENT', messageId: 'r1:msg:1', delta: 'lo' },
    ]);
    expect(
      mapper.map({
        type: 'model.usage',
        usage: {
          model: 'openai/gpt',
          promptTokens: 10,
          generatedTokens: 5,
          reasoningTokens: 2,
          cacheReadTokens: 3,
          cacheWriteTokens: 1,
        },
      }),
    ).toEqual([]);
    const done = mapper.map({ type: 'run.completed', text: 'Hello' });
    expect(done).toEqual([
      { type: 'TEXT_MESSAGE_END', messageId: 'r1:msg:1' },
      {
        type: 'RUN_FINISHED',
        threadId: 't1',
        runId: 'r1',
        usage: [
          {
            model: 'openai/gpt',
            inputTokens: 10,
            outputTokens: 5,
            totalTokens: 15,
            reasoningTokens: 2,
            cachedInputTokens: 3,
            cacheWriteInputTokens: 1,
          },
        ],
      },
    ]);
    expect(mapper.isClosed()).toBe(true);
    expect(mapper.map({ type: 'text-delta', text: 'late' })).toEqual([]);
  });

  test('falls back to final text when a run had no streamed text deltas', () => {
    const mapper = createAgUiMapper({ threadId: 't1', runId: 'r1' });
    const events = mapper.map({ type: 'done', text: 'Final answer' });
    expect(events).toEqual([
      { type: 'RUN_STARTED', threadId: 't1', runId: 'r1', protocolVersion: '1.0' },
      { type: 'TEXT_MESSAGE_START', messageId: 'r1:msg:1', role: 'assistant' },
      { type: 'TEXT_MESSAGE_CONTENT', messageId: 'r1:msg:1', delta: 'Final answer' },
      { type: 'TEXT_MESSAGE_END', messageId: 'r1:msg:1' },
      { type: 'RUN_FINISHED', threadId: 't1', runId: 'r1' },
    ]);
  });

  test('maps reasoning spans and messages and closes text before reasoning', () => {
    const mapper = createAgUiMapper({ threadId: 't1', runId: 'r1' });
    mapper.start();
    mapper.map({ type: 'text-delta', text: 'Before' });
    expect(mapper.map({ type: 'reasoning-start', id: 'think-1' })).toEqual([
      { type: 'TEXT_MESSAGE_END', messageId: 'r1:msg:1' },
      { type: 'REASONING_START', messageId: 'think-1' },
      { type: 'REASONING_MESSAGE_START', messageId: 'think-1', role: 'reasoning' },
    ]);
    expect(mapper.map({ type: 'reasoning-delta', id: 'think-1', text: 'step ' })).toEqual([
      { type: 'REASONING_MESSAGE_CONTENT', messageId: 'think-1', delta: 'step ' },
    ]);
    expect(mapper.map({ type: 'reasoning-delta', text: 'two' })).toEqual([
      { type: 'REASONING_MESSAGE_CONTENT', messageId: 'think-1', delta: 'two' },
    ]);
    expect(mapper.map({ type: 'reasoning-end', id: 'think-1' })).toEqual([
      { type: 'REASONING_MESSAGE_END', messageId: 'think-1' },
      { type: 'REASONING_END', messageId: 'think-1' },
    ]);
  });

  test('maps tool call lifecycle, results, and pending frontend calls', () => {
    const mapper = createAgUiMapper({ threadId: 't1', runId: 'r1' });
    mapper.start();
    expect(
      mapper.map({ type: 'tool', phase: 'streaming', toolCallId: 'c1', name: 'search' }),
    ).toEqual([{ type: 'TOOL_CALL_START', toolCallId: 'c1', toolCallName: 'search' }]);
    expect(
      mapper.map({
        type: 'tool',
        phase: 'requested',
        toolCallId: 'c1',
        name: 'search',
        input: { q: 'x' },
      }),
    ).toEqual([
      { type: 'TOOL_CALL_ARGS', toolCallId: 'c1', delta: '{"q":"x"}' },
      { type: 'TOOL_CALL_END', toolCallId: 'c1' },
    ]);
    expect(
      mapper.map({
        type: 'tool',
        phase: 'completed',
        toolCallId: 'c1',
        name: 'search',
        output: { hits: 2 },
      }),
    ).toEqual([
      {
        type: 'TOOL_CALL_RESULT',
        messageId: 'r1:tool:1',
        toolCallId: 'c1',
        content: '{"hits":2}',
      },
    ]);
    mapper.map({ type: 'tool', phase: 'requested', toolCallId: 'c2', name: 'cart', input: {} });
    const finished = mapper.map({ type: 'run.completed' });
    expect(finished).toEqual([
      {
        type: 'RUN_FINISHED',
        threadId: 't1',
        runId: 'r1',
        outcome: { type: 'success', pendingToolCallIds: ['c2'] },
      },
    ]);
  });

  test('maps failed tool calls to tool results with the error message', () => {
    const mapper = createAgUiMapper({ threadId: 't1', runId: 'r1' });
    const events = mapper.map({
      type: 'tool',
      phase: 'failed',
      toolCallId: 'c1',
      name: 'shell',
      input: { cmd: 'false' },
      message: 'exit 1',
    });
    expect(events).toEqual([
      { type: 'RUN_STARTED', threadId: 't1', runId: 'r1', protocolVersion: '1.0' },
      { type: 'TOOL_CALL_START', toolCallId: 'c1', toolCallName: 'shell' },
      { type: 'TOOL_CALL_ARGS', toolCallId: 'c1', delta: '{"cmd":"false"}' },
      { type: 'TOOL_CALL_END', toolCallId: 'c1' },
      {
        type: 'TOOL_CALL_RESULT',
        messageId: 'r1:tool:1',
        toolCallId: 'c1',
        content: 'exit 1',
      },
    ]);
  });

  test('maps ask events to an interrupted RUN_FINISHED outcome', () => {
    const mapper = createAgUiMapper({ threadId: 't1', runId: 'r1' });
    mapper.start();
    const events = mapper.map({
      type: 'ask',
      askId: 'ask-1',
      schema: { type: 'object', properties: { approved: { type: 'boolean' } } },
      source: 'permission',
      prompt: 'Allow shell?',
      tool: { name: 'shell', input: { cmd: 'ls' }, toolCallId: 'c1' },
    });
    expect(events).toEqual([
      {
        type: 'RUN_FINISHED',
        threadId: 't1',
        runId: 'r1',
        outcome: {
          type: 'interrupt',
          interrupts: [
            {
              id: 'ask-1',
              reason: 'permission',
              message: 'Allow shell?',
              toolCallId: 'c1',
              responseSchema: { type: 'object', properties: { approved: { type: 'boolean' } } },
            },
          ],
        },
      },
    ]);
    expect(mapper.isClosed()).toBe(true);
    expect(mapper.map({ type: 'text-delta', text: 'ignored' })).toEqual([]);
  });

  test('maps failures, cancellations, and errors with their outcomes', () => {
    const failed = createAgUiMapper({ threadId: 't1', runId: 'r1' });
    expect(failed.map({ type: 'run.failed', message: 'boom', code: 'bad' })).toEqual([
      { type: 'RUN_STARTED', threadId: 't1', runId: 'r1', protocolVersion: '1.0' },
      { type: 'RUN_ERROR', message: 'boom', code: 'bad' },
    ]);
    const cancelled = createAgUiMapper({ threadId: 't1', runId: 'r2' });
    expect(cancelled.map({ type: 'error', code: 'cancelled', message: 'run cancelled' })).toEqual([
      { type: 'RUN_STARTED', threadId: 't1', runId: 'r2', protocolVersion: '1.0' },
      {
        type: 'RUN_FINISHED',
        threadId: 't1',
        runId: 'r2',
        outcome: { type: 'cancelled' },
      },
    ]);
    const runCancelled = createAgUiMapper({ threadId: 't1', runId: 'r3' });
    expect(runCancelled.map({ type: 'run.cancelled', reason: 'stop' })).toEqual([
      { type: 'RUN_STARTED', threadId: 't1', runId: 'r3', protocolVersion: '1.0' },
      {
        type: 'RUN_FINISHED',
        threadId: 't1',
        runId: 'r3',
        outcome: { type: 'cancelled' },
      },
    ]);
    const error = createAgUiMapper({ threadId: 't1', runId: 'r4' });
    expect(error.map({ type: 'error', code: 'oops', message: 'failed' })).toEqual([
      { type: 'RUN_STARTED', threadId: 't1', runId: 'r4', protocolVersion: '1.0' },
      { type: 'RUN_ERROR', message: 'failed', code: 'oops' },
    ]);
  });

  test('maps subagents, steps, custom fallbacks, and state events', () => {
    const mapper = createAgUiMapper({ threadId: 't1', runId: 'r1' });
    const events = [
      ...mapper.map({
        type: 'agent.spawned',
        agentId: 'a1',
        spawnId: 's1',
        taskInput: 'research',
      }),
      ...mapper.map({ type: 'agent.completed', agentId: 'a1', spawnId: 's1' }),
      ...mapper.map({ type: 'map.started', nodeId: 'n1', count: 2 }),
      ...mapper.map({
        type: 'graph.trace',
        phase: 'node.started',
        nodeId: 'node-a',
        nodeType: 'agent',
      }),
      ...mapper.map({
        type: 'graph.trace',
        phase: 'node.completed',
        nodeId: 'node-a',
        nodeType: 'agent',
      }),
      ...mapper.map({ type: 'map.completed', nodeId: 'n1', ok: 2, failed: 0 }),
      ...mapper.map({ type: 'context', kind: 'mode_directive', text: 'fast', hash: 'h1' }),
      ...mapper.stateSnapshot({ step: 1 }),
      ...mapper.stateDelta([{ op: 'replace', path: '/step', value: 2 }]),
    ];
    expect(events).toEqual([
      { type: 'RUN_STARTED', threadId: 't1', runId: 'r1', protocolVersion: '1.0' },
      {
        type: 'SUBAGENT_STARTED',
        subagentRunId: 's1',
        name: 'a1',
        description: 'research',
      },
      {
        type: 'SUBAGENT_FINISHED',
        subagentRunId: 's1',
        outcome: { type: 'success' },
      },
      { type: 'STEP_STARTED', stepName: 'map:n1' },
      { type: 'STEP_STARTED', stepName: 'node:node-a' },
      { type: 'STEP_FINISHED', stepName: 'node:node-a' },
      { type: 'STEP_FINISHED', stepName: 'map:n1' },
      {
        type: 'CUSTOM',
        name: 'harness.context',
        value: {
          type: 'context',
          kind: 'mode_directive',
          text: 'fast',
          hash: 'h1',
        },
      },
      { type: 'STATE_SNAPSHOT', snapshot: { step: 1 } },
      { type: 'STATE_DELTA', delta: [{ op: 'replace', path: '/step', value: 2 }] },
    ]);
  });
});

describe('AG-UI input helpers', () => {
  test('extracts the last user message text from string and content parts', () => {
    const messages = [
      { role: 'user', content: 'first' },
      { role: 'assistant', content: 'reply' },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'hello ' },
          { type: 'image', url: 'ignored' },
          { type: 'text', text: 'world' },
        ],
      },
    ];
    expect(extractLastUserText(messages)).toBe('hello world');
    expect(extractLastUserText([{ role: 'assistant', content: 'only' }])).toBeNull();
  });

  test('accepts AG-UI input with optional ids, resume entries, and forwarded props', () => {
    const parsed = AgUiRunAgentInputSchema.parse({
      messages: [{ role: 'user', content: 'hi' }],
      resume: [{ interruptId: 'ask-1', status: 'resolved', payload: { approved: true } }],
      forwardedProps: { command: { resume: { approved: true } } },
      extra: 'tolerated',
    });
    expect(parsed.messages).toHaveLength(1);
    expect(legacyResumePayload(parsed.forwardedProps)).toEqual({
      payload: { approved: true },
    });
    expect(legacyResumePayload({ resume: 'ok' })).toEqual({ payload: 'ok' });
    expect(legacyResumePayload(null)).toBeNull();
  });
});
