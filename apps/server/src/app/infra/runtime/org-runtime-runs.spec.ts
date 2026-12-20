import { expect, test } from 'bun:test';
import { InMemoryRunEventStore, InMemoryRunLifecycleStore } from 'harnesys';
import { cancelThreadRun, type RunControlDeps, retryThreadRun } from './org-runtime-runs.ts';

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

test('retrying a failed child requeues it for claim and records run.resumed', async () => {
  const events = new InMemoryRunEventStore();
  const lifecycle = new InMemoryRunLifecycleStore(events);
  const runId = crypto.randomUUID();
  await lifecycle.create({
    runId,
    threadId: crypto.randomUUID(),
    agentId: 'agent-1',
    agentName: 'Agent',
    parentRunId: crypto.randomUUID(),
  });
  await lifecycle.claim(runId, 'instance-1', 60_000);
  await lifecycle.transition(runId, 1, {
    from: 'running',
    to: 'failed',
    events: [{ type: 'run.failed', message: 'boom' }],
  });
  let kicked = 0;

  await retryThreadRun({ ...depsOf(lifecycle), kick: () => (kicked += 1) }, runId);

  const record = await lifecycle.get(runId);
  expect(record?.status).toBe('queued');
  expect(record?.attempt).toBe(2);
  expect(kicked).toBe(1);
  const resumed = (await events.listByRun(runId)).filter((event) => event.type === 'run.resumed');
  expect(resumed).toHaveLength(1);
  expect((await lifecycle.listClaimable()).map((run) => run.runId)).toContain(runId);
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

test('retrying a failed root run also records a root retry marker', async () => {
  const events = new InMemoryRunEventStore();
  const lifecycle = new InMemoryRunLifecycleStore(events);
  const runId = crypto.randomUUID();
  await lifecycle.create({
    runId,
    threadId: crypto.randomUUID(),
    agentId: 'agent-1',
    agentName: 'Agent',
  });
  await lifecycle.claim(runId, 'instance-1', 60_000);
  await lifecycle.transition(runId, 1, {
    from: 'running',
    to: 'failed',
    events: [{ type: 'run.failed', message: 'boom' }],
  });
  await retryThreadRun(depsOf(lifecycle), runId);
  expect((await lifecycle.get(runId))?.status).toBe('queued');
  const resumed = (await events.listByRun(runId)).filter((event) => event.type === 'run.resumed');
  expect(resumed).toHaveLength(1);
  expect(resumed[0]).toMatchObject({ message: 'run retried by user' });
});
