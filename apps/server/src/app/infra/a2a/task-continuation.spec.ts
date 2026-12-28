import { describe, expect, test } from 'bun:test';
import { completedEvents, FakeBackend, TEST_AUTH, taskRecord } from './a2a.spec-fixtures.ts';
import { A2AExecutor, type A2AJsonRpcOutcome } from './executor.ts';
import { A2ATaskStore } from './task-store.ts';
import type { A2AStreamResponse, A2ATask, JsonRpcResponse } from './types.ts';

function setup(): { backend: FakeBackend; tasks: A2ATaskStore; executor: A2AExecutor } {
  const backend = new FakeBackend();
  const tasks = new A2ATaskStore();
  const executor = new A2AExecutor(backend, tasks);
  return { backend, tasks, executor };
}

function expectResponse(outcome: { kind: string }): A2AJsonRpcOutcome {
  if (outcome.kind !== 'response') {
    throw new Error('expected response outcome');
  }
  return outcome as A2AJsonRpcOutcome;
}

function resultOf<T>(response: JsonRpcResponse): T {
  if (!('result' in response)) {
    throw new Error('expected success response');
  }
  return response.result as T;
}

function errorOf(response: JsonRpcResponse): { code: number; reason: string } {
  if (!('error' in response)) {
    throw new Error('expected error response');
  }
  const data = response.error.data;
  const first = Array.isArray(data) ? (data[0] as { reason?: string } | undefined) : undefined;
  return { code: response.error.code, reason: first?.reason ?? '' };
}

function continuedMessage(taskId: string, text: string): Record<string, unknown> {
  return {
    jsonrpc: '2.0',
    id: 1,
    method: 'SendMessage',
    params: {
      message: {
        messageId: `msg-${text}`,
        taskId,
        role: 'ROLE_USER',
        parts: [{ text }],
      },
    },
  };
}

describe('A2A task continuation', () => {
  test('parks pendingAskId on ask and answers the parked run with a JSON payload', async () => {
    const { backend, tasks, executor } = setup();
    backend.nextEvents.push([
      {
        type: 'ask',
        askId: 'ask-1',
        schema: { type: 'object' },
        source: 'ask_user',
        prompt: 'OK?',
      },
    ]);
    const parked = expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 1,
        method: 'SendMessage',
        params: { message: { role: 'ROLE_USER', parts: [{ text: 'start' }] } },
      }),
    );
    const parkedTask = resultOf<{ task: A2ATask }>(parked.response).task;
    expect(parkedTask.status.state).toBe('TASK_STATE_INPUT_REQUIRED');
    const stored = tasks.get('org-1', 'agent-1', parkedTask.id);
    expect(stored?.pendingAskId).toBe('ask-1');

    backend.nextEvents.push(completedEvents('Finished'));
    const continued = expectResponse(
      await executor.handleRpc(TEST_AUTH, continuedMessage(parkedTask.id, '{"answer":42}')),
    );
    const task = resultOf<{ task: A2ATask }>(continued.response).task;
    expect(task.id).toBe(parkedTask.id);
    expect(task.status.state).toBe('TASK_STATE_COMPLETED');
    expect(backend.answeredAskIds).toEqual(['ask-1']);
    expect(backend.answerPayloads).toEqual([{ answer: 42 }]);
    expect(backend.calls.sendRun).toBe(1);
    expect(backend.calls.createThread).toBe(1);
    expect(backend.lastFromSeq).toBe(0);
    expect(task.history?.map((message) => message.role)).toEqual([
      'ROLE_USER',
      'ROLE_USER',
      'ROLE_AGENT',
    ]);
    expect(task.artifacts?.[0]?.parts[0]?.text).toBe('Finished');
    expect(stored?.pendingAskId).toBeNull();
  });

  test('maps approve/allow/deny/reject keywords and falls back to { text }', async () => {
    const { backend, tasks, executor } = setup();
    const cases: Array<[string, unknown]> = [
      ['approve', { approved: true }],
      ['ALLOW', { approved: true }],
      ['deny', { approved: false }],
      ['Reject', { approved: false }],
      ['just text', { text: 'just text' }],
      ['[1,2]', { text: '[1,2]' }],
    ];
    for (const [index, [text, expected]] of cases.entries()) {
      const taskId = `task-${index}`;
      tasks.create(
        taskRecord({
          id: taskId,
          contextId: `ctx-${index}`,
          state: 'TASK_STATE_INPUT_REQUIRED',
          pendingAskId: `ask-${index}`,
        }),
      );
      backend.nextEvents.push(completedEvents('ok'));
      const outcome = expectResponse(
        await executor.handleRpc(TEST_AUTH, continuedMessage(taskId, text)),
      );
      expect(resultOf<{ task: A2ATask }>(outcome.response).task.status.state).toBe(
        'TASK_STATE_COMPLETED',
      );
      expect(backend.answerPayloads.at(-1)).toEqual(expected);
    }
    expect(backend.answeredAskIds).toEqual(['ask-0', 'ask-1', 'ask-2', 'ask-3', 'ask-4', 'ask-5']);
    expect(backend.calls.sendRun).toBe(0);
  });

  test('continues a parked task referenced only by contextId', async () => {
    const { backend, tasks, executor } = setup();
    tasks.create(
      taskRecord({
        id: 'task-ctx',
        contextId: 'ctx-park',
        state: 'TASK_STATE_INPUT_REQUIRED',
        pendingAskId: 'ask-ctx',
      }),
    );
    backend.nextEvents.push(completedEvents('Resumed'));
    const outcome = expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 2,
        method: 'SendMessage',
        params: {
          message: {
            contextId: 'ctx-park',
            role: 'ROLE_USER',
            parts: [{ text: 'continue' }],
          },
        },
      }),
    );
    const task = resultOf<{ task: A2ATask }>(outcome.response).task;
    expect(task.id).toBe('task-ctx');
    expect(task.status.state).toBe('TASK_STATE_COMPLETED');
    expect(backend.calls.sendRun).toBe(0);
    expect(backend.answeredAskIds).toEqual(['ask-ctx']);
  });

  test('failed continuation preserves the parked task and reports a protocol error', async () => {
    const { backend, tasks, executor } = setup();
    tasks.create(
      taskRecord({
        id: 'task-fail',
        state: 'TASK_STATE_INPUT_REQUIRED',
        pendingAskId: 'ask-fail',
        history: [{ messageId: 'u1', role: 'ROLE_USER', parts: [{ text: 'start' }] }],
      }),
    );
    backend.answerError = new Error('run is already completed');
    const failed = expectResponse(
      await executor.handleRpc(TEST_AUTH, continuedMessage('task-fail', 'go')),
    );
    expect(errorOf(failed.response)).toEqual({
      code: -32004,
      reason: 'TASK_CONTINUATION_FAILED',
    });
    const stored = tasks.get('org-1', 'agent-1', 'task-fail');
    expect(stored?.state).toBe('TASK_STATE_INPUT_REQUIRED');
    expect(stored?.pendingAskId).toBe('ask-fail');
    expect(stored?.history).toHaveLength(1);
    expect(backend.calls.sendRun).toBe(0);

    tasks.create(taskRecord({ id: 'task-no-ask', state: 'TASK_STATE_INPUT_REQUIRED' }));
    const unsupported = expectResponse(
      await executor.handleRpc(TEST_AUTH, continuedMessage('task-no-ask', 'go')),
    );
    expect(errorOf(unsupported.response)).toEqual({
      code: -32004,
      reason: 'TASK_CONTINUATION_UNSUPPORTED',
    });

    tasks.create(taskRecord({ id: 'task-working', state: 'TASK_STATE_WORKING' }));
    const busy = expectResponse(
      await executor.handleRpc(TEST_AUTH, continuedMessage('task-working', 'go')),
    );
    expect(errorOf(busy.response)).toEqual({
      code: -32004,
      reason: 'TASK_NOT_ACCEPTING_MESSAGES',
    });
    expect(backend.calls.sendRun).toBe(0);
  });

  test('SendStreamingMessage continues the same task and yields a working prelude', async () => {
    const { backend, tasks, executor } = setup();
    tasks.create(
      taskRecord({
        id: 'task-stream-continue',
        state: 'TASK_STATE_INPUT_REQUIRED',
        pendingAskId: 'ask-stream',
      }),
    );
    backend.nextEvents.push(completedEvents('Streamed continuation'));
    const streamed = await executor.handleRpc(TEST_AUTH, {
      jsonrpc: '2.0',
      id: 9,
      method: 'SendStreamingMessage',
      params: {
        message: {
          taskId: 'task-stream-continue',
          role: 'ROLE_USER',
          parts: [{ text: 'please continue' }],
        },
      },
    });
    if (streamed.kind !== 'stream') {
      throw new Error('expected stream');
    }
    const events: A2AStreamResponse[] = [];
    for await (const event of streamed.events) {
      events.push(event);
    }
    expect(events[0]).toMatchObject({
      task: { id: 'task-stream-continue', status: { state: 'TASK_STATE_WORKING' } },
    });
    expect(events[1]).toMatchObject({
      statusUpdate: { status: { state: 'TASK_STATE_WORKING' } },
    });
    expect(events.at(-1)).toMatchObject({
      statusUpdate: { status: { state: 'TASK_STATE_COMPLETED' } },
    });
    expect(backend.answerPayloads).toEqual([{ text: 'please continue' }]);
  });
});
