import { expect, test } from 'bun:test';
import { InMemoryRunEventStore, InMemoryRunLifecycleStore } from 'harnesys';
import { cancelThreadRun, type RunControlDeps } from './org-runtime-runs.ts';

interface RunningRun {
  runId: string;
  lifecycle: InMemoryRunLifecycleStore;
  events: InMemoryRunEventStore;
}

async function runningRun(): Promise<RunningRun> {
  const events = new InMemoryRunEventStore();
  const lifecycle = new InMemoryRunLifecycleStore(events);
  const runId = crypto.randomUUID();
  await lifecycle.create({
    runId,
    threadId: crypto.randomUUID(),
    agentId: 'agent-1',
    agentName: 'Agent',
  });
  await lifecycle.claim(runId, 'relay-foreign-instance', 24 * 60 * 60 * 1000);
  return { runId, lifecycle, events };
}

function depsOf(lifecycle: InMemoryRunLifecycleStore): RunControlDeps {
  return {
    lifecycle,
    requestedSkills: new Map(),
    requestedModes: new Map(),
    sessionFor: async () => {
      throw new Error('sessionFor must not be used to cancel a run');
    },
    kick: () => {},
  };
}

test('cancels a running run held by a foreign lease', async () => {
  const { runId, lifecycle, events } = await runningRun();

  await cancelThreadRun(depsOf(lifecycle), runId);

  expect((await lifecycle.get(runId))?.status).toBe('cancelled');
  const cancelled = (await events.listByRun(runId)).filter(
    (event) => event.type === 'run.cancelled',
  );
  expect(cancelled).toHaveLength(1);
});

test('cancelling a cancelled run is a no-op', async () => {
  const { runId, lifecycle, events } = await runningRun();
  const deps = depsOf(lifecycle);
  await cancelThreadRun(deps, runId);
  const eventCount = (await events.listByRun(runId)).length;

  await cancelThreadRun(deps, runId);

  expect((await lifecycle.get(runId))?.status).toBe('cancelled');
  expect(await events.listByRun(runId)).toHaveLength(eventCount);
});

test('cancel tolerates an executor that terminalizes the run first', async () => {
  const { runId, lifecycle, events } = await runningRun();
  const transition = lifecycle.transition.bind(lifecycle);
  let raced = false;
  lifecycle.transition = async (id, epoch, patch) => {
    if (!raced && patch.to === 'cancelled') {
      raced = true;
      await transition(id, epoch, {
        from: 'running',
        to: 'cancelled',
        events: [{ type: 'run.cancelled', reason: 'engine aborted' }],
      });
    }
    return transition(id, epoch, patch);
  };

  await cancelThreadRun(depsOf(lifecycle), runId);

  expect((await lifecycle.get(runId))?.status).toBe('cancelled');
  const cancelled = (await events.listByRun(runId)).filter(
    (event) => event.type === 'run.cancelled',
  );
  expect(cancelled).toHaveLength(1);
});
