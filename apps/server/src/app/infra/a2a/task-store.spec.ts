import { describe, expect, test } from 'bun:test';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { TEST_NOW, taskRecord, tempLayout } from './a2a.spec-fixtures.ts';
import { A2ATaskStore } from './task-store.ts';

describe('A2A task store persistence', () => {
  test('persists tasks and push configs to disk and repairs in-flight tasks on reload', () => {
    const { layout, cleanup } = tempLayout();
    try {
      const store = new A2ATaskStore(layout);
      const parked = store.create(
        taskRecord({
          id: 'task-parked',
          state: 'TASK_STATE_INPUT_REQUIRED',
          pendingAskId: 'ask-parked',
          history: [{ messageId: 'u1', role: 'ROLE_USER', parts: [{ text: 'hi' }] }],
          artifacts: [{ artifactId: 'response', name: 'response', parts: [{ text: 'partial' }] }],
          pushConfigs: [
            {
              id: 'cfg-1',
              taskId: 'task-parked',
              url: 'https://hooks.example.test/a',
              token: 'secret',
            },
          ],
        }),
      );
      store.create(
        taskRecord({
          id: 'task-flight',
          state: 'TASK_STATE_WORKING',
          runId: 'run-flight',
        }),
      );
      expect(parked.id).toBe('task-parked');

      const path = join(layout.orgDataDir('org-1'), 'a2a', 'tasks.json');
      const mode = statSync(path).mode & 0o777;
      expect(mode).toBe(0o600);
      expect(JSON.parse(readFileSync(path, 'utf8'))).toMatchObject({ version: 1 });

      const reloaded = new A2ATaskStore(layout);
      const parkedAgain = reloaded.get('org-1', 'agent-1', 'task-parked');
      expect(parkedAgain).toMatchObject({
        state: 'TASK_STATE_INPUT_REQUIRED',
        pendingAskId: 'ask-parked',
        history: [{ messageId: 'u1', role: 'ROLE_USER', parts: [{ text: 'hi' }] }],
        artifacts: [{ artifactId: 'response', name: 'response', parts: [{ text: 'partial' }] }],
      });
      expect(reloaded.listPushConfigs('org-1', 'agent-1', 'task-parked')).toEqual([
        {
          id: 'cfg-1',
          taskId: 'task-parked',
          url: 'https://hooks.example.test/a',
          token: 'secret',
        },
      ]);

      const flight = reloaded.get('org-1', 'agent-1', 'task-flight');
      expect(flight?.state).toBe('TASK_STATE_FAILED');
      expect(flight?.pendingAskId).toBeNull();
      expect(flight?.statusMessage?.parts[0]?.text).toContain('interrupted by server restart');

      const repairedOnDisk = JSON.parse(readFileSync(path, 'utf8')) as {
        tasks: Array<{ id: string; state: string }>;
      };
      expect(repairedOnDisk.tasks.find((task) => task.id === 'task-flight')?.state).toBe(
        'TASK_STATE_FAILED',
      );

      const third = new A2ATaskStore(layout);
      expect(third.get('org-1', 'agent-1', 'task-flight')?.state).toBe('TASK_STATE_FAILED');
      expect(third.get('org-2', 'agent-1', 'task-parked')).toBeUndefined();
    } finally {
      cleanup();
    }
  });

  test('persists state, history, artifact mutations and push config changes via save', () => {
    const { layout, cleanup } = tempLayout();
    try {
      const store = new A2ATaskStore(layout);
      const task = store.create(taskRecord({ id: 'task-mutate' }));
      task.state = 'TASK_STATE_COMPLETED';
      task.responseText = 'final';
      task.history.push({ messageId: 'a1', role: 'ROLE_AGENT', parts: [{ text: 'final' }] });
      task.artifacts.push({ artifactId: 'response', name: 'response', parts: [{ text: 'final' }] });
      store.save('org-1');
      store.upsertPushConfig('org-1', 'agent-1', 'task-mutate', {
        id: 'cfg-a',
        taskId: 'task-mutate',
        url: 'https://hooks.example.test/mutate',
      });

      const reloaded = new A2ATaskStore(layout);
      const loaded = reloaded.get('org-1', 'agent-1', 'task-mutate');
      expect(loaded?.state).toBe('TASK_STATE_COMPLETED');
      expect(loaded?.responseText).toBe('final');
      expect(loaded?.history).toHaveLength(1);
      expect(loaded?.artifacts).toHaveLength(1);
      expect(reloaded.listPushConfigs('org-1', 'agent-1', 'task-mutate')).toHaveLength(1);
      expect(reloaded.deletePushConfig('org-1', 'agent-1', 'task-mutate', 'cfg-a')).toEqual({
        taskFound: true,
        deleted: true,
      });
      expect(reloaded.delete('org-1', 'agent-1', 'task-mutate')).toBe(true);
      const afterDelete = new A2ATaskStore(layout);
      expect(afterDelete.get('org-1', 'agent-1', 'task-mutate')).toBeUndefined();
    } finally {
      cleanup();
    }
  });

  test('caps stored tasks per org and evicts the oldest entries', () => {
    const store = new A2ATaskStore();
    for (let index = 0; index < 502; index += 1) {
      const stamp = new Date(Date.parse(TEST_NOW) + index * 1000).toISOString();
      store.create(
        taskRecord({
          id: `task-${String(index).padStart(4, '0')}`,
          createdAt: stamp,
          updatedAt: stamp,
        }),
      );
    }
    const tasks = store.list('org-1', 'agent-1');
    expect(tasks).toHaveLength(500);
    expect(tasks[0]?.id).toBe('task-0002');
    expect(tasks.at(-1)?.id).toBe('task-0501');
  });
});
