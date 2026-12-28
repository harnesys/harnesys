import { describe, expect, test } from 'bun:test';
import { completedEvents, FakeBackend, TEST_AUTH, taskRecord } from './a2a.spec-fixtures.ts';
import { A2AExecutor, type A2AJsonRpcOutcome } from './executor.ts';
import { A2ATaskStore } from './task-store.ts';
import {
  A2A_METHODS,
  type A2ATask,
  canonicalA2AMethod,
  type JsonRpcResponse,
  requiredCapabilityForMethod,
} from './types.ts';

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

describe('A2A full v1.0 method surface', () => {
  test('maps canonical methods, legacy aliases and capabilities', () => {
    expect(canonicalA2AMethod('message/send')).toBe(A2A_METHODS.sendMessage);
    expect(canonicalA2AMethod('tasks/list')).toBe(A2A_METHODS.listTasks);
    expect(canonicalA2AMethod('tasks/resubscribe')).toBe(A2A_METHODS.subscribeToTask);
    expect(canonicalA2AMethod('tasks/pushNotificationConfig/set')).toBe(
      A2A_METHODS.createPushConfig,
    );
    expect(canonicalA2AMethod('tasks/pushNotificationConfig/get')).toBe(A2A_METHODS.getPushConfig);
    expect(canonicalA2AMethod('tasks/pushNotificationConfig/list')).toBe(
      A2A_METHODS.listPushConfigs,
    );
    expect(canonicalA2AMethod('tasks/pushNotificationConfig/delete')).toBe(
      A2A_METHODS.deletePushConfig,
    );
    expect(canonicalA2AMethod('agent/getAuthenticatedExtendedCard')).toBe(
      A2A_METHODS.getExtendedAgentCard,
    );
    expect(requiredCapabilityForMethod('SubscribeToTask')).toBe('desk.write');
    expect(requiredCapabilityForMethod('CreateTaskPushNotificationConfig')).toBe('desk.write');
    expect(requiredCapabilityForMethod('DeleteTaskPushNotificationConfig')).toBe('desk.write');
    expect(requiredCapabilityForMethod('ListTasks')).toBe('desk.read');
    expect(requiredCapabilityForMethod('GetTaskPushNotificationConfig')).toBe('desk.read');
    expect(requiredCapabilityForMethod('ListTaskPushNotificationConfigs')).toBe('desk.read');
    expect(requiredCapabilityForMethod('GetExtendedAgentCard')).toBe('desk.read');
  });

  test('ListTasks paginates, filters, scopes by agent and honors history/artifact flags', async () => {
    const { tasks, executor } = setup();
    const history = [{ messageId: 'm1', role: 'ROLE_AGENT' as const, parts: [{ text: 'done' }] }];
    const artifacts = [{ artifactId: 'a1', name: 'out', parts: [{ text: 'artifact' }] }];
    tasks.create(
      taskRecord({
        id: 't1',
        contextId: 'c1',
        state: 'TASK_STATE_COMPLETED',
        history,
        artifacts,
        createdAt: '2026-01-01T00:00:01.000Z',
      }),
    );
    tasks.create(
      taskRecord({
        id: 't2',
        contextId: 'c1',
        state: 'TASK_STATE_FAILED',
        createdAt: '2026-01-01T00:00:02.000Z',
      }),
    );
    tasks.create(
      taskRecord({
        id: 't3',
        contextId: 'c2',
        state: 'TASK_STATE_WORKING',
        createdAt: '2026-01-01T00:00:03.000Z',
      }),
    );
    tasks.create(
      taskRecord({
        id: 'other-agent',
        agentId: 'agent-2',
        createdAt: '2026-01-01T00:00:04.000Z',
      }),
    );

    const first = expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 1,
        method: A2A_METHODS.listTasks,
        params: { pageSize: 2 },
      }),
    );
    const page1 = resultOf<{
      tasks: A2ATask[];
      nextPageToken?: string;
      pageSize: number;
      totalSize: number;
    }>(first.response);
    expect(page1.tasks.map((task) => task.id)).toEqual(['t1', 't2']);
    expect(page1.totalSize).toBe(3);
    expect(page1.pageSize).toBe(2);
    expect(typeof page1.nextPageToken).toBe('string');
    expect(page1.tasks[0]?.artifacts).toHaveLength(1);
    expect(page1.tasks[0]?.history).toHaveLength(1);

    const second = expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 2,
        method: 'tasks/list',
        params: { pageSize: 2, pageToken: page1.nextPageToken },
      }),
    );
    const page2 = resultOf<{ tasks: A2ATask[]; nextPageToken?: string; totalSize: number }>(
      second.response,
    );
    expect(page2.tasks.map((task) => task.id)).toEqual(['t3']);
    expect(page2.nextPageToken).toBeUndefined();

    const filtered = expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 3,
        method: 'ListTasks',
        params: { contextId: 'c1', historyLength: 0, includeArtifacts: false },
      }),
    );
    const filteredResult = resultOf<{ tasks: A2ATask[]; totalSize: number }>(filtered.response);
    expect(filteredResult.totalSize).toBe(2);
    expect(filteredResult.tasks.map((task) => task.id)).toEqual(['t1', 't2']);
    expect(filteredResult.tasks[0]?.history).toBeUndefined();
    expect(filteredResult.tasks[0]?.artifacts).toBeUndefined();

    const failedOnly = expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 31,
        method: 'ListTasks',
        params: { status: 'TASK_STATE_FAILED' },
      }),
    );
    const failedResult = resultOf<{ tasks: A2ATask[]; totalSize: number }>(failedOnly.response);
    expect(failedResult.totalSize).toBe(1);
    expect(failedResult.tasks.map((task) => task.id)).toEqual(['t2']);

    const flagged = expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 4,
        method: 'ListTasks',
        params: { contextId: 'c1', state: 'TASK_STATE_COMPLETED', historyLength: 0 },
      }),
    );
    const flaggedTask = resultOf<{ tasks: A2ATask[] }>(flagged.response).tasks[0];
    expect(flaggedTask?.history).toBeUndefined();
    expect(flaggedTask?.artifacts).toHaveLength(1);

    const noArtifacts = expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 5,
        method: 'ListTasks',
        params: { includeArtifacts: false },
      }),
    );
    expect(
      resultOf<{ tasks: A2ATask[] }>(noArtifacts.response).tasks.every(
        (task) => task.artifacts === undefined,
      ),
    ).toBe(true);

    for (const params of [
      { pageSize: 0 },
      { pageSize: 101 },
      { pageSize: 1.5 },
      { state: 'NOPE' },
      { pageToken: 'not-a-token' },
      { includeArtifacts: 'yes' },
    ]) {
      const invalid = expectResponse(
        await executor.handleRpc(TEST_AUTH, {
          jsonrpc: '2.0',
          id: 6,
          method: 'ListTasks',
          params,
        }),
      );
      expect(errorOf(invalid.response)).toEqual({ code: -32602, reason: 'INVALID_PARAMS' });
    }
  });

  test('GetExtendedAgentCard returns a valid card including rpcUrl', async () => {
    const { executor } = setup();
    const outcome = expectResponse(
      await executor.handleRpc(
        TEST_AUTH,
        { jsonrpc: '2.0', id: 11, method: 'GetExtendedAgentCard', params: {} },
        { rpcUrl: 'https://example.test/api/a2a/org-1/agents/agent-1' },
      ),
    );
    const card = resultOf<{
      name: string;
      capabilities: Record<string, boolean>;
      supportedInterfaces: Array<{ url: string }>;
    }>(outcome.response);
    expect(card.name).toBe('Researcher');
    expect(card.capabilities).toEqual({
      streaming: true,
      pushNotifications: true,
      extendedAgentCard: true,
    });
    expect(card.supportedInterfaces[0]?.url).toBe(
      'https://example.test/api/a2a/org-1/agents/agent-1',
    );

    const legacy = expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 12,
        method: 'agent/getAuthenticatedExtendedCard',
        params: {},
      }),
    );
    expect(resultOf<{ name: string }>(legacy.response).name).toBe('Researcher');
  });

  test('supports data parts and rejects file parts with contentNotSupported', async () => {
    const { backend, executor } = setup();
    backend.nextEvents.push(completedEvents('Answer'));
    const sent = expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 21,
        method: 'SendMessage',
        params: {
          message: {
            messageId: 'data-1',
            role: 'ROLE_USER',
            parts: [{ data: { city: 'Paris' } }, { text: 'weather?' }],
          },
        },
      }),
    );
    const task = resultOf<{ task: A2ATask }>(sent.response).task;
    expect(backend.sentTexts).toEqual(['{"city":"Paris"}\nweather?']);
    expect(task.history?.[0]?.parts[0]).toEqual({ data: { city: 'Paris' } });

    for (const part of [
      { url: 'file:///etc/passwd' },
      { file: { uri: 'https://example.test/a.pdf' } },
      { raw: 'base64bytes', mediaType: 'application/pdf' },
    ]) {
      const rejected = expectResponse(
        await executor.handleRpc(TEST_AUTH, {
          jsonrpc: '2.0',
          id: 22,
          method: 'SendMessage',
          params: {
            message: { role: 'ROLE_USER', parts: [part] },
          },
        }),
      );
      const error = errorOf(rejected.response);
      expect(error).toEqual({ code: -32005, reason: 'CONTENT_TYPE_NOT_SUPPORTED' });
      expect(JSON.stringify(rejected.response)).not.toContain('/etc/passwd');
    }
    expect(backend.calls.sendRun).toBe(1);

    const invalid = expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 23,
        method: 'SendMessage',
        params: { message: { role: 'ROLE_USER', parts: [{}] } },
      }),
    );
    expect(errorOf(invalid.response)).toEqual({ code: -32602, reason: 'INVALID_PARAMS' });
  });
});
