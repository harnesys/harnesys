import { describe, expect, test } from 'bun:test';
import type { WorkflowDefinition, WorkflowTemplate, WorkflowVersion } from '@harnesys/contracts';
import { nullLogger } from '../../application/workflows/runs/workflow-runtime.fakes.ts';
import { createRuntimeHarness } from '../../application/workflows/runs/workflow-runtime.fixture.ts';
import {
  edge,
  endNode,
  makeSpec,
  startNode,
  WORKFLOW_ID,
} from '../../application/workflows/runs/workflow-spec.fixtures.ts';
import type { EventsWatchAudience } from '../../domain/events-watch/events-watch-audience.ts';
import {
  EventsWatchHubPort,
  type EventsWatchSubscription,
} from '../../domain/events-watch/events-watch-hub.port.ts';
import { toWorkflowRunPublic } from '../../domain/workflow/run/workflow-run.ts';
import { InProcessWorkflowDefinitionEvents } from '../workflows/definitions/in-process-workflow-definition-events.ts';
import { InProcessWorkflowRuntimeEvents } from '../workflows/runtime/memory/in-process-workflow-events.ts';
import {
  WORKFLOW_RUNS_WATCH_TOPIC,
  WORKFLOWS_WATCH_TOPIC,
  WorkflowWatchPublisher,
} from './events-watch.workflow.ts';

class FakeHub extends EventsWatchHubPort {
  readonly published: Array<{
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

const ORG_ID = 'org-1';

function definition(id = 'wf-1'): WorkflowDefinition {
  return {
    id,
    orgId: ORG_ID,
    slug: `workflow-${id}`,
    name: 'Audit',
    description: 'Audit files',
    tags: ['audit'],
    status: 'active',
    activeVersionId: 'ver-1',
    draftVersionId: null,
    latestVersionNumber: 1,
    versionCount: 1,
    createdBy: null,
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:01.000Z',
  };
}

function version(id = 'ver-1'): WorkflowVersion {
  return {
    id,
    definitionId: 'wf-1',
    versionNumber: 1,
    status: 'published',
    spec: {
      schemaVersion: 1,
      meta: { name: 'Audit', tags: [] },
      inputs: {},
      outputs: {},
      phases: [],
      graph: { nodes: [], edges: [] },
    },
    inputSchema: {},
    outputSchema: {},
    capabilities: {
      agents: [],
      tools: [],
      usesScripts: false,
      usesIssueOps: false,
      usesNotify: false,
      usesHuman: false,
      usesWorktrees: false,
      usesSubflows: false,
      subflowWorkflowIds: [],
    },
    contentHash: 'hash',
    publishedAt: '2026-01-01T00:00:01.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function template(id = 'tpl-1'): WorkflowTemplate {
  return {
    id,
    source: 'org',
    name: 'Template',
    description: '',
    tags: [],
    spec: version().spec,
    createdBy: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:01.000Z',
  };
}

describe('WorkflowWatchPublisher definition events', () => {
  test('publishes self-sufficient definition and template frames on the org workflows topic', () => {
    const hub = new FakeHub();
    const runtimeEvents = new InProcessWorkflowRuntimeEvents();
    const definitionEvents = new InProcessWorkflowDefinitionEvents();
    const watcher = new WorkflowWatchPublisher(hub, runtimeEvents, definitionEvents, nullLogger());
    watcher.onModuleInit();

    const publishedDefinition = definition();
    const publishedVersion = version();
    const createdTemplate = template();
    definitionEvents.emit({
      type: 'definition',
      action: 'published',
      orgId: ORG_ID,
      workflowId: 'wf-1',
      versionId: 'ver-1',
      definition: publishedDefinition,
      version: publishedVersion,
      versions: [publishedVersion],
      at: '2026-01-01T00:00:01.000Z',
    });
    definitionEvents.emit({
      type: 'template',
      action: 'template_created',
      orgId: ORG_ID,
      templateId: 'tpl-1',
      template: createdTemplate,
      at: '2026-01-01T00:00:02.000Z',
    });

    expect(hub.published).toEqual([
      {
        orgId: ORG_ID,
        topic: WORKFLOWS_WATCH_TOPIC,
        data: {
          orgId: ORG_ID,
          kind: 'definition',
          action: 'published',
          workflowId: 'wf-1',
          versionId: 'ver-1',
          definition: publishedDefinition,
          version: publishedVersion,
          versions: [publishedVersion],
          updatedAt: '2026-01-01T00:00:01.000Z',
        },
      },
      {
        orgId: ORG_ID,
        topic: WORKFLOWS_WATCH_TOPIC,
        data: {
          orgId: ORG_ID,
          kind: 'template',
          action: 'template_created',
          templateId: 'tpl-1',
          template: createdTemplate,
          updatedAt: '2026-01-01T00:00:02.000Z',
        },
      },
    ]);

    watcher.onModuleDestroy();
    definitionEvents.emit({
      type: 'definition',
      action: 'deleted',
      orgId: ORG_ID,
      workflowId: 'wf-2',
      at: '2026-01-01T00:00:03.000Z',
    });
    expect(hub.published).toHaveLength(2);
  });

  test('run watch frames carry the complete public run and human task payload', async () => {
    const harness = createRuntimeHarness();
    const hub = new FakeHub();
    const definitionEvents = new InProcessWorkflowDefinitionEvents();
    const watcher = new WorkflowWatchPublisher(
      hub,
      harness.runtimeEvents,
      definitionEvents,
      nullLogger(),
    );
    watcher.onModuleInit();
    harness.registerWorkflow(
      WORKFLOW_ID,
      makeSpec({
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
          endNode(),
        ],
        edges: [edge('start', 'gate'), edge('gate', 'end')],
      }),
    );
    const run = await harness.start(WORKFLOW_ID, {});
    await harness.driveUntil(async () => (await harness.run(run.id)).status === 'waiting');
    const tasks = await harness.tasks(run.id);
    watcher.onModuleDestroy();

    const frames = hub.published
      .filter((entry) => entry.topic === WORKFLOW_RUNS_WATCH_TOPIC)
      .map(
        (entry) =>
          entry.data as {
            type: string;
            runId: string;
            run: ReturnType<typeof toWorkflowRunPublic>;
            humanTask?: { id: string };
          },
      );
    const created = frames.find((frame) => frame.type === 'created');
    expect(created?.run.id).toBe(run.id);
    expect(created?.run.definitionId).toBe(run.definitionId);
    expect(created?.run.status).toBeDefined();
    const human = frames.find((frame) => frame.humanTask !== undefined);
    expect(human?.humanTask?.id).toBe(tasks[0]?.id);
    expect(human?.run.id).toBe(run.id);
  });
});
