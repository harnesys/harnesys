import { describe, expect, test } from 'bun:test';
import { FakeBackend, TEST_AUTH, taskRecord } from './a2a.spec-fixtures.ts';
import { A2AExecutor, type A2AJsonRpcOutcome } from './executor.ts';
import {
  type A2APushPayload,
  type A2APushSender,
  A2AWebhookSender,
  signA2APushBody,
} from './push-notifier.ts';
import { A2ATaskStore } from './task-store.ts';
import type { A2APushNotificationConfig, JsonRpcResponse } from './types.ts';

function setup(pushSender?: A2APushSender): {
  backend: FakeBackend;
  tasks: A2ATaskStore;
  executor: A2AExecutor;
} {
  const backend = new FakeBackend();
  const tasks = new A2ATaskStore();
  const executor = new A2AExecutor(backend, tasks, pushSender);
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

describe('A2A push notification configs and delivery', () => {
  test('creates, lists, gets and deletes multiple configs with validation', async () => {
    const { tasks, executor } = setup();
    tasks.create(taskRecord({ id: 'task-push', state: 'TASK_STATE_WORKING' }));

    const created = expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 1,
        method: 'CreateTaskPushNotificationConfig',
        params: {
          taskId: 'task-push',
          pushNotificationConfig: {
            url: 'https://hooks.example.test/a',
            token: 's3cret',
          },
        },
      }),
    );
    const first = resultOf<A2APushNotificationConfig>(created.response);
    expect(first.taskId).toBe('task-push');
    expect(first.url).toBe('https://hooks.example.test/a');
    expect(first.token).toBe('s3cret');
    expect(first.id.length).toBeGreaterThan(0);

    const legacy = expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 2,
        method: 'tasks/pushNotificationConfig/set',
        params: {
          taskId: 'task-push',
          id: 'cfg-legacy',
          url: 'http://hooks.example.test/b',
        },
      }),
    );
    expect(resultOf<A2APushNotificationConfig>(legacy.response).id).toBe('cfg-legacy');

    const listed = expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 3,
        method: 'ListTaskPushNotificationConfigs',
        params: { taskId: 'task-push' },
      }),
    );
    expect(resultOf<A2APushNotificationConfig[]>(listed.response).map((c) => c.id)).toEqual([
      first.id,
      'cfg-legacy',
    ]);

    const legacyList = expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 4,
        method: 'tasks/pushNotificationConfig/list',
        params: { id: 'task-push' },
      }),
    );
    expect(resultOf<A2APushNotificationConfig[]>(legacyList.response)).toHaveLength(2);

    for (const params of [
      { taskId: 'task-push', pushNotificationConfigId: first.id },
      { taskId: 'task-push', id: 'cfg-legacy' },
      { id: first.id },
    ]) {
      const got = expectResponse(
        await executor.handleRpc(TEST_AUTH, {
          jsonrpc: '2.0',
          id: 5,
          method: 'GetTaskPushNotificationConfig',
          params,
        }),
      );
      expect(resultOf<A2APushNotificationConfig>(got.response).taskId).toBe('task-push');
    }

    const ambiguous = expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 6,
        method: 'GetTaskPushNotificationConfig',
        params: { taskId: 'task-push' },
      }),
    );
    expect(errorOf(ambiguous.response)).toEqual({ code: -32602, reason: 'INVALID_PARAMS' });

    const deleted = expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 7,
        method: 'DeleteTaskPushNotificationConfig',
        params: { taskId: 'task-push', id: first.id },
      }),
    );
    expect(resultOf<null>(deleted.response)).toBeNull();
    expect(tasks.listPushConfigs('org-1', 'agent-1', 'task-push')).toHaveLength(1);

    const missingConfig = expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 8,
        method: 'GetTaskPushNotificationConfig',
        params: { taskId: 'task-push', pushNotificationConfigId: first.id },
      }),
    );
    expect(errorOf(missingConfig.response)).toEqual({
      code: -32006,
      reason: 'PUSH_NOTIFICATION_CONFIG_NOT_FOUND',
    });

    const missingTask = expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 9,
        method: 'ListTaskPushNotificationConfigs',
        params: { taskId: 'missing' },
      }),
    );
    expect(errorOf(missingTask.response)).toEqual({ code: -32001, reason: 'TASK_NOT_FOUND' });

    for (const params of [
      { taskId: 'task-push', pushNotificationConfig: { url: 'ftp://hooks.example.test/a' } },
      { taskId: 'task-push', pushNotificationConfig: { url: 'not a url' } },
      {
        taskId: 'task-push',
        pushNotificationConfig: { url: 'https://hooks.example.test/a', token: 5 },
      },
      { taskId: 'task-push', pushNotificationConfig: {} },
      { pushNotificationConfig: { url: 'https://hooks.example.test/a' } },
      {
        taskId: 'task-push',
        pushNotificationConfig: { url: 'https://hooks.example.test/a', metadata: 'x' },
      },
    ]) {
      const invalid = expectResponse(
        await executor.handleRpc(TEST_AUTH, {
          jsonrpc: '2.0',
          id: 10,
          method: 'CreateTaskPushNotificationConfig',
          params,
        }),
      );
      expect(errorOf(invalid.response)).toEqual({ code: -32602, reason: 'INVALID_PARAMS' });
    }
  });

  test('posts signed webhook payloads on status updates and tolerates failures', async () => {
    const requests: Array<{ url: string; init: RequestInit }> = [];
    const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      requests.push({ url: String(url), init: init ?? {} });
      return new Response(null, { status: 204 });
    }) as typeof fetch;
    const { tasks, executor } = setup(new A2AWebhookSender(fakeFetch));
    tasks.create(taskRecord({ id: 'task-hook', state: 'TASK_STATE_WORKING' }));
    const config: A2APushNotificationConfig = {
      id: 'cfg-1',
      taskId: 'task-hook',
      url: 'https://hooks.example.test/task',
      token: 'hook-secret',
    };
    tasks.upsertPushConfig('org-1', 'agent-1', 'task-hook', config);
    tasks.upsertPushConfig('org-1', 'agent-1', 'task-hook', {
      id: 'cfg-2',
      taskId: 'task-hook',
      url: 'https://hooks.example.test/second',
    });

    const canceled = expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 11,
        method: 'CancelTask',
        params: { id: 'task-hook' },
      }),
    );
    expect(
      resultOf<{ task: { status: { state: string } } }>(canceled.response).task.status.state,
    ).toBe('TASK_STATE_CANCELED');
    expect(requests).toHaveLength(2);
    const signed = requests.find((request) => request.url === config.url);
    if (signed === undefined) {
      throw new Error('missing signed delivery');
    }
    const headers = signed.init.headers as Record<string, string>;
    expect(signed.init.method).toBe('POST');
    expect(headers['Content-Type']).toBe('application/json');
    expect(headers.Authorization).toBe('Bearer hook-secret');
    expect(headers['X-Harnesys-Event']).toBe('statusUpdate');
    expect(headers['X-Harnesys-Task-Id']).toBe('task-hook');
    const body = String(signed.init.body);
    expect(headers['X-Harnesys-Signature']).toBe(`sha256=${signA2APushBody('hook-secret', body)}`);
    const payload = JSON.parse(body) as A2APushPayload;
    expect(payload.kind).toBe('statusUpdate');
    expect(payload.taskId).toBe('task-hook');
    expect(payload.task.status.state).toBe('TASK_STATE_CANCELED');
    expect('statusUpdate' in payload && payload.statusUpdate.status.state).toBe(
      'TASK_STATE_CANCELED',
    );
    expect(signed.init.signal).toBeInstanceOf(AbortSignal);

    const unsigned = requests.find((request) => request.url !== config.url);
    expect(unsigned).toBeDefined();
    const unsignedHeaders = unsigned?.init.headers as Record<string, string>;
    expect(unsignedHeaders.Authorization).toBeUndefined();
    expect(unsignedHeaders['X-Harnesys-Signature']).toBeUndefined();

    let rejectingCalls = 0;
    const rejectingFetch: typeof fetch = Object.assign(
      async (): Promise<Response> => {
        rejectingCalls += 1;
        throw new Error('receiver offline');
      },
      { preconnect: fetch.preconnect },
    );
    const failing = setup(new A2AWebhookSender(rejectingFetch));
    failing.tasks.create(taskRecord({ id: 'task-offline', state: 'TASK_STATE_WORKING' }));
    failing.tasks.upsertPushConfig('org-1', 'agent-1', 'task-offline', {
      id: 'cfg-offline',
      taskId: 'task-offline',
      url: 'https://hooks.example.test/offline',
      token: 'offline-secret',
    });
    const offlineCanceled = expectResponse(
      await failing.executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 12,
        method: 'CancelTask',
        params: { id: 'task-offline' },
      }),
    );
    expect(
      resultOf<{ task: { status: { state: string } } }>(offlineCanceled.response).task.status.state,
    ).toBe('TASK_STATE_CANCELED');
    expect(rejectingCalls).toBe(1);
  });
});
