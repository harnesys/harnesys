import { describe, expect, test } from 'bun:test';
import { TEST_NOW, taskRecord } from './a2a.spec-fixtures.ts';
import { applySessionEventToTask } from './event-mapper.ts';
import { A2ATaskStore, toA2ATask } from './task-store.ts';

describe('A2A task event mapping', () => {
  test('maps text deltas into working status and response artifact chunks', () => {
    const task = taskRecord();
    const first = applySessionEventToTask(task, { type: 'text-delta', text: 'Hel' }, TEST_NOW);
    expect(first).toEqual([
      {
        statusUpdate: {
          taskId: 'task-1',
          contextId: 'ctx-1',
          status: { state: 'TASK_STATE_WORKING', timestamp: TEST_NOW },
        },
      },
      {
        artifactUpdate: {
          taskId: 'task-1',
          contextId: 'ctx-1',
          artifact: {
            artifactId: 'response',
            name: 'response',
            parts: [{ text: 'Hel', mediaType: 'text/plain' }],
          },
          append: false,
          lastChunk: false,
        },
      },
    ]);
    const second = applySessionEventToTask(task, { type: 'text-delta', text: 'lo' }, TEST_NOW);
    expect(second).toHaveLength(1);
    expect(task.responseText).toBe('Hello');
    expect(task.artifacts[0]?.parts[0]?.text).toBe('Hello');
    expect(second[0]).toMatchObject({ artifactUpdate: { append: true } });
  });

  test('maps completion to a completed task with final history and artifacts', () => {
    const task = taskRecord();
    applySessionEventToTask(task, { type: 'text-delta', text: 'Hello' }, TEST_NOW);
    const completed = applySessionEventToTask(
      task,
      { type: 'run.completed', text: 'Hello' },
      TEST_NOW,
    );
    expect(completed).toEqual([
      {
        statusUpdate: {
          taskId: 'task-1',
          contextId: 'ctx-1',
          status: { state: 'TASK_STATE_COMPLETED', timestamp: TEST_NOW },
        },
      },
    ]);
    expect(task.state).toBe('TASK_STATE_COMPLETED');
    expect(task.history.map((message) => message.role)).toEqual(['ROLE_AGENT']);
    expect(task.history[0]?.parts[0]?.text).toBe('Hello');
    expect(applySessionEventToTask(task, { type: 'text-delta', text: 'late' }, TEST_NOW)).toEqual(
      [],
    );
  });

  test('maps ask to input-required, cancellation to canceled and failure to failed', () => {
    const asked = taskRecord({ id: 'task-2', contextId: 'ctx-2' });
    const inputRequired = applySessionEventToTask(
      asked,
      {
        type: 'ask',
        askId: 'ask-1',
        schema: { type: 'object' },
        source: 'ask_user',
        prompt: 'Which city?',
      },
      TEST_NOW,
    );
    expect(inputRequired[0]).toMatchObject({
      statusUpdate: {
        taskId: 'task-2',
        status: {
          state: 'TASK_STATE_INPUT_REQUIRED',
          message: { role: 'ROLE_AGENT', parts: [{ text: 'Which city?' }] },
        },
      },
    });
    expect(asked.pendingAskId).toBe('ask-1');
    const canceled = applySessionEventToTask(
      asked,
      { type: 'run.cancelled', reason: 'stopped' },
      TEST_NOW,
    );
    expect(canceled[0]).toMatchObject({
      statusUpdate: { status: { state: 'TASK_STATE_CANCELED' } },
    });

    const failed = taskRecord({ id: 'task-3', contextId: 'ctx-3' });
    const failedEvents = applySessionEventToTask(
      failed,
      { type: 'run.failed', message: 'boom' },
      TEST_NOW,
    );
    expect(failedEvents[0]).toMatchObject({
      statusUpdate: {
        status: {
          state: 'TASK_STATE_FAILED',
          message: { role: 'ROLE_AGENT', parts: [{ text: 'boom' }] },
        },
      },
    });
  });

  test('serializes historyLength and scopes task store lookups', () => {
    const task = taskRecord({
      history: [
        { messageId: 'm1', role: 'ROLE_USER', parts: [{ text: 'one' }] },
        { messageId: 'm2', role: 'ROLE_AGENT', parts: [{ text: 'two' }] },
      ],
    });
    expect(toA2ATask(task, 0).history).toBeUndefined();
    expect(toA2ATask(task, 1).history?.map((message) => message.messageId)).toEqual(['m2']);
    expect(toA2ATask(task).history).toHaveLength(2);

    const store = new A2ATaskStore();
    store.create(task);
    expect(store.get('org-1', 'agent-1', 'task-1')).toBe(task);
    expect(store.get('org-1', 'agent-2', 'task-1')).toBeUndefined();
    expect(store.findByContext('org-1', 'agent-1', 'ctx-1')).toBe(task);
  });
});
