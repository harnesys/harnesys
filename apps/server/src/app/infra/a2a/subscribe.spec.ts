import { describe, expect, test } from 'bun:test';
import { FakeBackend, TEST_AUTH, taskRecord } from './a2a.spec-fixtures.ts';
import { A2AExecutor, type A2AJsonRpcOutcome } from './executor.ts';
import { A2ATaskStore } from './task-store.ts';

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

describe('A2A SubscribeToTask', () => {
  test('streams live updates, closes on terminal and cleans up on abort', async () => {
    const { tasks, executor } = setup();
    tasks.create(taskRecord({ id: 'task-live', state: 'TASK_STATE_WORKING' }));
    const live = await executor.handleRpc(TEST_AUTH, {
      jsonrpc: '2.0',
      id: 31,
      method: 'tasks/resubscribe',
      params: { id: 'task-live' },
    });
    expect(live.kind).toBe('stream');
    if (live.kind !== 'stream') {
      throw new Error('expected stream');
    }
    const iterator = live.events[Symbol.asyncIterator]();
    const snapshot = await iterator.next();
    expect(snapshot.value).toMatchObject({ task: { id: 'task-live' } });
    const pending = iterator.next();
    expectResponse(
      await executor.handleRpc(TEST_AUTH, {
        jsonrpc: '2.0',
        id: 32,
        method: 'CancelTask',
        params: { id: 'task-live' },
      }),
    );
    const updated = await pending;
    expect(updated.value).toMatchObject({
      statusUpdate: { taskId: 'task-live', status: { state: 'TASK_STATE_CANCELED' } },
    });
    expect((await iterator.next()).done).toBe(true);

    tasks.create(taskRecord({ id: 'task-done', state: 'TASK_STATE_COMPLETED' }));
    const terminal = await executor.handleRpc(TEST_AUTH, {
      jsonrpc: '2.0',
      id: 33,
      method: 'SubscribeToTask',
      params: { id: 'task-done', historyLength: 0 },
    });
    if (terminal.kind !== 'stream') {
      throw new Error('expected stream');
    }
    const terminalEvents: unknown[] = [];
    for await (const event of terminal.events) {
      terminalEvents.push(event);
    }
    expect(terminalEvents).toHaveLength(1);
    expect(terminalEvents[0]).toMatchObject({
      task: { id: 'task-done', status: { state: 'TASK_STATE_COMPLETED' } },
    });

    tasks.create(taskRecord({ id: 'task-abort', state: 'TASK_STATE_WORKING' }));
    const abort = new AbortController();
    const aborted = await executor.handleRpc(
      TEST_AUTH,
      { jsonrpc: '2.0', id: 34, method: 'SubscribeToTask', params: { id: 'task-abort' } },
      { signal: abort.signal },
    );
    if (aborted.kind !== 'stream') {
      throw new Error('expected stream');
    }
    const abortIterator = aborted.events[Symbol.asyncIterator]();
    await abortIterator.next();
    abort.abort();
    expect((await abortIterator.next()).done).toBe(true);
  });
});
