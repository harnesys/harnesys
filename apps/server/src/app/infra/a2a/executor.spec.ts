import { describe, expect, test } from 'bun:test';
import { completedEvents, FakeBackend, TEST_AUTH, taskRecord } from './a2a.spec-fixtures.ts';
import { A2AExecutor, type A2AJsonRpcOutcome } from './executor.ts';
import { A2ATaskStore } from './task-store.ts';
import { A2A_METHODS, type A2ATask, buildAgentCard, type JsonRpcResponse } from './types.ts';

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

function taskOf(response: JsonRpcResponse): A2ATask {
  if (!('result' in response)) {
    throw new Error('expected success response');
  }
  return (response.result as { task: A2ATask }).task;
}

function taskError(response: JsonRpcResponse): { code: number; reason: string } {
  if (!('error' in response)) {
    throw new Error('expected error response');
  }
  const data = response.error.data;
  const first = Array.isArray(data) ? (data[0] as { reason?: string } | undefined) : undefined;
  return { code: response.error.code, reason: first?.reason ?? '' };
}

describe('A2A executor JSON-RPC and agent card', () => {
  test('builds a v1.0 agent card with bearer security and JSONRPC interface', () => {
    const card = buildAgentCard({
      agent: {
        name: 'Researcher',
        role: 'Research agent',
        instructions: 'Answer questions.',
        skills: ['research'],
      },
      rpcUrl: 'https://example.test/api/a2a/org-1/agents/agent-1',
    });
    expect(card.supportedInterfaces).toEqual([
      {
        url: 'https://example.test/api/a2a/org-1/agents/agent-1',
        protocolBinding: 'JSONRPC',
        protocolVersion: '1.0',
      },
    ]);
    expect(card.capabilities).toEqual({
      streaming: true,
      pushNotifications: true,
      extendedAgentCard: true,
    });
    expect(card.securitySchemes).toHaveProperty('bearerAuth');
    expect(card.securityRequirements).toEqual([{ schemes: { bearerAuth: { list: [] } } }]);
    expect(card.skills[0]?.id).toBe('research');
  });

  test('SendMessage completes synchronously, reuses context and returns history', async () => {
    const { backend, executor } = setup();
    backend.nextEvents.push(completedEvents('Hello back'));
    const sent = expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 1,
        method: A2A_METHODS.sendMessage,
        params: {
          message: {
            messageId: 'msg-1',
            role: 'ROLE_USER',
            parts: [{ text: 'Hello' }],
          },
        },
      }),
    );
    const task = taskOf(sent.response);
    expect(task.status).toMatchObject({ state: 'TASK_STATE_COMPLETED' });
    expect(task.artifacts).toEqual([
      {
        artifactId: 'response',
        name: 'response',
        parts: [{ text: 'Hello back', mediaType: 'text/plain' }],
      },
    ]);
    expect(task.history?.map((message) => message.role)).toEqual(['ROLE_USER', 'ROLE_AGENT']);

    backend.nextEvents.push(completedEvents('Second answer'));
    const second = expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 2,
        method: 'message/send',
        params: {
          message: {
            messageId: 'msg-2',
            contextId: task.contextId,
            role: 'ROLE_USER',
            parts: [{ text: 'Follow up' }],
          },
        },
      }),
    );
    expect(taskOf(second.response).status.state).toBe('TASK_STATE_COMPLETED');
    expect(backend.calls.createThread).toBe(1);
  });

  test('GetTask honors historyLength and reports task and method errors', async () => {
    const { backend, executor } = setup();
    backend.nextEvents.push(completedEvents('Done'));
    const sent = expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 1,
        method: A2A_METHODS.sendMessage,
        params: {
          message: { role: 'ROLE_USER', parts: [{ text: 'Hi' }] },
        },
      }),
    );
    const taskId = taskOf(sent.response).id;
    const got = expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 3,
        method: A2A_METHODS.getTask,
        params: { id: taskId, historyLength: 0 },
      }),
    );
    expect(taskOf(got.response).history).toBeUndefined();

    const missing = expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 4,
        method: A2A_METHODS.getTask,
        params: { id: 'missing' },
      }),
    );
    expect(taskError(missing.response)).toEqual({ code: -32001, reason: 'TASK_NOT_FOUND' });

    const unknown = expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 5,
        method: 'DoesNotExist',
        params: {},
      }),
    );
    expect(taskError(unknown.response)).toEqual({ code: -32601, reason: 'METHOD_NOT_FOUND' });

    const push = expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 6,
        method: 'CreateTaskPushNotificationConfig',
        params: {},
      }),
    );
    expect(taskError(push.response)).toEqual({
      code: -32602,
      reason: 'INVALID_PARAMS',
    });
  });

  test('SendStreamingMessage yields task, artifactUpdate and final statusUpdate', async () => {
    const { backend, executor } = setup();
    backend.nextEvents.push(completedEvents('Streamed'));
    const streamed = await executor.handleRpc(TEST_AUTH, {
      jsonrpc: '2.0',
      id: 7,
      method: A2A_METHODS.sendStreamingMessage,
      params: {
        message: {
          messageId: 'msg-3',
          role: 'ROLE_USER',
          parts: [{ text: 'Stream please' }],
        },
      },
    });
    expect(streamed.kind).toBe('stream');
    if (streamed.kind !== 'stream') {
      throw new Error('expected stream outcome');
    }
    const events: unknown[] = [];
    for await (const event of streamed.events) {
      events.push(event);
    }
    expect(events[0]).toHaveProperty('task');
    expect(events.some((event) => 'artifactUpdate' in (event as object))).toBe(true);
    expect(events.at(-1)).toMatchObject({
      statusUpdate: { status: { state: 'TASK_STATE_COMPLETED' } },
    });
    expect(JSON.stringify(events)).not.toContain('"kind"');
  });

  test('CancelTask cancels active tasks and rejects completed tasks', async () => {
    const { backend, tasks, executor } = setup();
    tasks.create(
      taskRecord({
        id: 'task-cancel',
        runId: 'run-cancel',
        state: 'TASK_STATE_WORKING',
      }),
    );
    const canceled = expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 8,
        method: A2A_METHODS.cancelTask,
        params: { id: 'task-cancel' },
      }),
    );
    expect(taskOf(canceled.response).status.state).toBe('TASK_STATE_CANCELED');
    expect(backend.canceledRunIds).toEqual(['run-cancel']);

    tasks.create(
      taskRecord({
        id: 'task-done',
        state: 'TASK_STATE_COMPLETED',
      }),
    );
    const notCancelable = expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 9,
        method: A2A_METHODS.cancelTask,
        params: { id: 'task-done' },
      }),
    );
    expect(taskError(notCancelable.response)).toEqual({
      code: -32002,
      reason: 'TASK_NOT_CANCELABLE',
    });
  });
});
