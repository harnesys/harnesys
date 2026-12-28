import { describe, expect, test } from 'bun:test';
import {
  WORKFLOW_PLATFORM_EVENT_HUMAN_REQUESTED,
  WORKFLOW_PLATFORM_EVENT_HUMAN_RESPONDED,
  WORKFLOW_PLATFORM_EVENT_RUN_SETTLED,
  WORKFLOW_PLATFORM_EVENT_RUN_STARTED,
} from '@harnesys/contracts';
import { createRuntimeHarness } from '../../application/workflows/runs/workflow-runtime.fixture.ts';
import {
  edge,
  endNode,
  makeSpec,
  startNode,
  WORKFLOW_ID,
} from '../../application/workflows/runs/workflow-spec.fixtures.ts';
import {
  EventBusPort,
  type HostEventHandler,
  type HostEventSubscription,
} from '../../domain/events/event-bus.port.ts';
import type { EventsWatchAudience } from '../../domain/events-watch/events-watch-audience.ts';
import {
  EventsWatchHubPort,
  type EventsWatchSubscription,
} from '../../domain/events-watch/events-watch-hub.port.ts';
import {
  WORKFLOW_RUNS_WATCH_TOPIC,
  WORKFLOWS_WATCH_TOPIC,
  WorkflowWatchPublisher,
} from '../events-watch/events-watch.workflow.ts';
import { InProcessWorkflowDefinitionEvents } from '../workflows/definitions/in-process-workflow-definition-events.ts';
import { WorkflowEventsBridge } from './workflow-events.bridge.ts';

class FakeHub extends EventsWatchHubPort {
  published: Array<{
    orgId: string;
    topic: string;
    data: unknown;
    audience?: EventsWatchAudience;
  }> = [];
  override publish(
    orgId: string,
    topic: string,
    data: unknown,
    audience?: EventsWatchAudience,
  ): void {
    this.published.push({ orgId, topic, data, ...(audience === undefined ? {} : { audience }) });
  }
  override resync(): void {}
  override subscribe(): EventsWatchSubscription {
    return { drain: () => [], close: () => {} };
  }
}

class FakeBus extends EventBusPort {
  published: Array<{ orgId: string; name: string; payload: unknown }> = [];
  override publish(orgId: string, name: string, payload: unknown): void {
    this.published.push({ orgId, name, payload });
  }
  override subscribe(
    _orgId: string,
    _patterns: readonly string[],
    _handler: HostEventHandler,
  ): HostEventSubscription {
    return { close: () => {} };
  }
}

describe('workflow events bridge and watch publisher', () => {
  test('publishes platform events and workflow-runs watch frames across a human run', async () => {
    const h = createRuntimeHarness();
    const hub = new FakeHub();
    const bus = new FakeBus();
    const definitionEvents = new InProcessWorkflowDefinitionEvents();
    const watcher = new WorkflowWatchPublisher(hub, h.runtimeEvents, definitionEvents, h.logger);
    const bridge = new WorkflowEventsBridge(h.runtimeEvents, bus, h.logger);
    watcher.onModuleInit();
    bridge.onModuleInit();
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'gate',
          type: 'human',
          kind: 'approval',
          title: 'Gate',
          allowAttachments: false,
          onTimeout: 'fail',
        },
        endNode('end', { decision: '{{ steps.gate.output.decision }}' }),
      ],
      edges: [edge('start', 'gate'), edge('gate', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'waiting');
    const tasks = await h.tasks(run.id);
    const task = tasks[0];
    if (task === undefined) {
      throw new Error('expected human task');
    }
    await h.respondHumanTask.execute({
      orgId: h.orgId,
      taskId: task.id,
      body: { response: { kind: 'approval', decision: 'approved' } },
      principal: {
        kind: 'user',
        userId: h.userId,
        capabilities: ['desk.write'],
        orgId: h.orgId,
        isHostAdmin: false,
      },
    });
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    const definition = {
      id: WORKFLOW_ID,
      orgId: h.orgId,
      slug: 'audit',
      name: 'Audit',
      description: '',
      archivedAt: null,
      tags: [],
      status: 'active' as const,
      activeVersionId: run.versionId,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:05.000Z',
    };
    definitionEvents.emit({
      type: 'definition',
      action: 'published',
      orgId: h.orgId,
      workflowId: WORKFLOW_ID,
      versionId: run.versionId,
      definition,
      at: '2026-01-01T00:00:05.000Z',
    });
    bridge.onModuleDestroy();
    watcher.onModuleDestroy();

    const names = bus.published.map((entry) => entry.name);
    expect(names).toContain(WORKFLOW_PLATFORM_EVENT_RUN_STARTED);
    expect(names).toContain(WORKFLOW_PLATFORM_EVENT_HUMAN_REQUESTED);
    expect(names).toContain(WORKFLOW_PLATFORM_EVENT_HUMAN_RESPONDED);
    expect(names).toContain(WORKFLOW_PLATFORM_EVENT_RUN_SETTLED);
    const started = bus.published.find(
      (entry) => entry.name === WORKFLOW_PLATFORM_EVENT_RUN_STARTED,
    );
    expect(started?.payload).toMatchObject({
      orgId: h.orgId,
      runId: run.id,
      workflowId: WORKFLOW_ID,
      versionId: run.versionId,
      origin: 'api',
    });
    const settled = bus.published.find(
      (entry) => entry.name === WORKFLOW_PLATFORM_EVENT_RUN_SETTLED,
    );
    expect(settled?.payload).toMatchObject({
      runId: run.id,
      workflowId: WORKFLOW_ID,
      status: 'completed',
      outcome: 'completed',
    });
    const humanRequested = bus.published.find(
      (entry) => entry.name === WORKFLOW_PLATFORM_EVENT_HUMAN_REQUESTED,
    );
    expect(humanRequested?.payload).toMatchObject({
      runId: run.id,
      taskId: task.id,
      kind: 'approval',
      pathKey: 'root/human:gate',
    });

    const frames = hub.published
      .filter((entry) => entry.topic === WORKFLOW_RUNS_WATCH_TOPIC)
      .map(
        (entry) =>
          entry.data as {
            type: string;
            runId: string;
            status: string;
            humanTaskId?: string;
            run: { id: string; definitionId: string; status: string };
            humanTask?: { id: string };
          },
      );
    expect(frames.some((frame) => frame.type === 'created' && frame.runId === run.id)).toBe(true);
    expect(frames.some((frame) => frame.type === 'settled' && frame.status === 'completed')).toBe(
      true,
    );
    expect(frames.some((frame) => frame.humanTaskId === task.id)).toBe(true);
    expect(frames.every((frame) => frame.run.id === frame.runId)).toBe(true);
    expect(frames.some((frame) => frame.run.status === 'completed')).toBe(true);
    expect(frames.some((frame) => frame.humanTask?.id === task.id)).toBe(true);

    const definitionFrames = hub.published
      .filter((entry) => entry.topic === WORKFLOWS_WATCH_TOPIC)
      .map((entry) => entry.data);
    expect(definitionFrames).toEqual([
      {
        orgId: h.orgId,
        kind: 'definition',
        action: 'published',
        workflowId: WORKFLOW_ID,
        versionId: run.versionId,
        definition,
        updatedAt: '2026-01-01T00:00:05.000Z',
      },
    ]);
  });
});
