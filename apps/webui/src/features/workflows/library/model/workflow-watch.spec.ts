import { describe, expect, test } from 'bun:test';
import type {
  GetWorkflowRunResponse,
  WorkflowDefinition,
  WorkflowHumanTask,
  WorkflowRun,
  WorkflowSpec,
  WorkflowStep,
  WorkflowTemplate,
  WorkflowVersion,
} from '@harnesys/contracts';
import type {
  EventsWatchWorkflowRunsFrame,
  EventsWatchWorkflowsFrame,
} from '@harnesys/studio-shared';
import { QueryClient } from '@tanstack/react-query';
import {
  workflowQueryKey,
  workflowRunQueryKey,
  workflowRunsQueryKey,
  workflowsQueryKey,
  workflowTemplatesQueryKey,
  workflowVersionsQueryKey,
} from '@/shared/api/workflows';
import {
  applyWorkflowDefinitionMutation,
  applyWorkflowDeletedMutation,
  applyWorkflowHumanTaskToRunCache,
  applyWorkflowRunsWatchFrame,
  applyWorkflowsWatchFrame,
  applyWorkflowTemplateMutation,
  syncWorkflowRunDetailCache,
  upsertWorkflowStepInRunCache,
} from './workflow-watch';

const ORG_ID = 'org-1';
const WORKFLOW_ID = 'wf-1';
const VERSION_ID = 'ver-1';
const RUN_ID = 'run-1';

const spec: WorkflowSpec = {
  schemaVersion: 1,
  meta: { name: 'Audit', tags: [] },
  inputs: {},
  outputs: {},
  phases: [],
  graph: { nodes: [], edges: [] },
};

function definition(overrides: Partial<WorkflowDefinition> = {}): WorkflowDefinition {
  return {
    id: WORKFLOW_ID,
    orgId: ORG_ID,
    slug: 'audit',
    name: 'Audit',
    description: 'Audit files',
    tags: ['audit'],
    status: 'draft',
    activeVersionId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:01.000Z',
    ...overrides,
  };
}

function version(id = VERSION_ID, overrides: Partial<WorkflowVersion> = {}): WorkflowVersion {
  return {
    id,
    definitionId: WORKFLOW_ID,
    versionNumber: 1,
    status: 'draft',
    spec,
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
    contentHash: `hash-${id}`,
    publishedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function run(overrides: Partial<WorkflowRun> = {}): WorkflowRun {
  return {
    id: RUN_ID,
    orgId: ORG_ID,
    definitionId: WORKFLOW_ID,
    versionId: VERSION_ID,
    definitionName: 'Audit',
    versionNumber: 1,
    origin: 'ui',
    status: 'running',
    outcome: null,
    initiator: null,
    inputs: {},
    usage: {
      usd: 0,
      tokens: 0,
      steps: 1,
      agentCalls: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    startedAt: '2026-01-01T00:00:01.000Z',
    settledAt: null,
    ...overrides,
  };
}

function step(overrides: Partial<WorkflowStep> = {}): WorkflowStep {
  return {
    id: 'step-1',
    runId: RUN_ID,
    pathKey: 'root/agent:work',
    nodeId: 'work',
    nodeType: 'agent',
    status: 'running',
    currentAttempt: 1,
    inputHash: 'hash',
    artifactRefs: [],
    startedAt: '2026-01-01T00:00:02.000Z',
    settledAt: null,
    ...overrides,
  };
}

function task(overrides: Partial<WorkflowHumanTask> = {}): WorkflowHumanTask {
  return {
    id: 'task-1',
    orgId: ORG_ID,
    runId: RUN_ID,
    stepId: 'step-1',
    pathKey: 'root/human:gate',
    kind: 'approval',
    schema: null,
    payload: { title: 'Approve', allowAttachments: false },
    status: 'pending',
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function template(overrides: Partial<WorkflowTemplate> = {}): WorkflowTemplate {
  return {
    id: 'tpl-1',
    source: 'org',
    name: 'Template',
    description: '',
    tags: [],
    spec,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:01.000Z',
    ...overrides,
  };
}

function frame(overrides: Partial<EventsWatchWorkflowsFrame> = {}): EventsWatchWorkflowsFrame {
  return {
    orgId: ORG_ID,
    kind: 'definition',
    action: 'updated',
    workflowId: WORKFLOW_ID,
    updatedAt: '2026-01-01T00:00:01.000Z',
    ...overrides,
  };
}

function runFrame(
  overrides: Partial<EventsWatchWorkflowRunsFrame> = {},
): EventsWatchWorkflowRunsFrame {
  const current = overrides.run ?? run();
  return {
    orgId: ORG_ID,
    type: 'updated',
    runId: current.id,
    workflowId: current.definitionId,
    status: current.status,
    outcome: current.outcome,
    run: current,
    updatedAt: '2026-01-01T00:00:02.000Z',
    ...overrides,
  };
}

function guardedClient(): {
  queryClient: QueryClient;
  counters: { invalidations: number; fetches: number };
} {
  const queryClient = new QueryClient();
  const counters = { invalidations: 0, fetches: 0 };
  const originalInvalidate = queryClient.invalidateQueries.bind(queryClient);
  queryClient.invalidateQueries = ((...args: Parameters<typeof originalInvalidate>) => {
    counters.invalidations += 1;
    return originalInvalidate(...args);
  }) as typeof queryClient.invalidateQueries;
  const originalFetch = queryClient.fetchQuery.bind(queryClient);
  queryClient.fetchQuery = ((...args: Parameters<typeof originalFetch>) => {
    counters.fetches += 1;
    return originalFetch(...args);
  }) as typeof queryClient.fetchQuery;
  return { queryClient, counters };
}

describe('workflow watch cache updates', () => {
  test('definition frame upserts list, detail and versions directly', () => {
    const { queryClient, counters } = guardedClient();
    const initial = definition();
    const updated = definition({ name: 'Audit v2', updatedAt: '2026-01-01T00:00:02.000Z' });
    const draft = version('ver-2', {
      versionNumber: 2,
      spec: { ...spec, meta: { name: 'v2', tags: [] } },
    });
    queryClient.setQueryData(workflowsQueryKey(ORG_ID), [initial]);
    queryClient.setQueryData(workflowQueryKey(ORG_ID, WORKFLOW_ID), initial);
    queryClient.setQueryData(workflowVersionsQueryKey(ORG_ID, WORKFLOW_ID), [version()]);

    applyWorkflowsWatchFrame(queryClient, ORG_ID, frame({ definition: updated, version: draft }));

    expect(queryClient.getQueryData<WorkflowDefinition[]>(workflowsQueryKey(ORG_ID))).toEqual([
      updated,
    ]);
    expect(
      queryClient.getQueryData<WorkflowDefinition>(workflowQueryKey(ORG_ID, WORKFLOW_ID)),
    ).toEqual(updated);
    expect(
      queryClient
        .getQueryData<WorkflowVersion[]>(workflowVersionsQueryKey(ORG_ID, WORKFLOW_ID))
        ?.map((entry) => entry.id),
    ).toEqual(['ver-2', 'ver-1']);
    expect(counters).toEqual({ invalidations: 0, fetches: 0 });
  });

  test('publish frame upserts the published version and archived/deleted frames remove entries', () => {
    const { queryClient, counters } = guardedClient();
    const initial = definition({ status: 'active', activeVersionId: VERSION_ID });
    const published = version(VERSION_ID, {
      status: 'published',
      publishedAt: '2026-01-01T00:00:02.000Z',
    });
    queryClient.setQueryData(workflowsQueryKey(ORG_ID), [initial]);
    queryClient.setQueryData(workflowQueryKey(ORG_ID, WORKFLOW_ID), initial);
    queryClient.setQueryData(workflowVersionsQueryKey(ORG_ID, WORKFLOW_ID), [
      version(VERSION_ID, { status: 'draft' }),
    ]);

    applyWorkflowsWatchFrame(
      queryClient,
      ORG_ID,
      frame({ action: 'published', version: published }),
    );
    expect(
      queryClient.getQueryData<WorkflowVersion[]>(
        workflowVersionsQueryKey(ORG_ID, WORKFLOW_ID),
      )?.[0]?.status,
    ).toBe('published');

    const archived = definition({ status: 'archived' });
    applyWorkflowsWatchFrame(
      queryClient,
      ORG_ID,
      frame({ action: 'archived', definition: archived }),
    );
    expect(queryClient.getQueryData<WorkflowDefinition[]>(workflowsQueryKey(ORG_ID))).toEqual([]);
    expect(
      queryClient.getQueryData<WorkflowDefinition>(workflowQueryKey(ORG_ID, WORKFLOW_ID))?.status,
    ).toBe('archived');

    applyWorkflowsWatchFrame(
      queryClient,
      ORG_ID,
      frame({ action: 'deleted', definition: undefined }),
    );
    expect(queryClient.getQueryData(workflowQueryKey(ORG_ID, WORKFLOW_ID))).toBeUndefined();
    expect(queryClient.getQueryData(workflowVersionsQueryKey(ORG_ID, WORKFLOW_ID))).toBeUndefined();
    expect(counters).toEqual({ invalidations: 0, fetches: 0 });
  });

  test('template frames upsert and remove template list entries directly', () => {
    const { queryClient, counters } = guardedClient();
    const key = [...workflowTemplatesQueryKey(ORG_ID), 'list'] as const;
    queryClient.setQueryData(key, []);
    const created = template();
    applyWorkflowsWatchFrame(queryClient, ORG_ID, {
      orgId: ORG_ID,
      kind: 'template',
      action: 'template_created',
      templateId: created.id,
      template: created,
      updatedAt: '2026-01-01T00:00:01.000Z',
    });
    expect(queryClient.getQueryData<WorkflowTemplate[]>(key)).toEqual([created]);

    applyWorkflowsWatchFrame(queryClient, ORG_ID, {
      orgId: ORG_ID,
      kind: 'template',
      action: 'template_deleted',
      templateId: created.id,
      updatedAt: '2026-01-01T00:00:02.000Z',
    });
    expect(queryClient.getQueryData<WorkflowTemplate[]>(key)).toEqual([]);
    expect(counters).toEqual({ invalidations: 0, fetches: 0 });
  });

  test('run frame updates run lists, run detail and human tasks without refetching', () => {
    const { queryClient, counters } = guardedClient();
    const listKey = workflowRunsQueryKey(ORG_ID, { workflowId: WORKFLOW_ID, limit: 50 });
    const detailKey = workflowRunQueryKey(ORG_ID, RUN_ID);
    const taskKey = ['workflow-human-tasks', ORG_ID, 'inbox', 'item-1'] as const;
    const running = run({ status: 'running' });
    const runningTask = task();
    queryClient.setQueryData(listKey, [running]);
    queryClient.setQueryData<GetWorkflowRunResponse>(detailKey, {
      run: running,
      steps: [step()],
      humanTasks: [runningTask],
      amendments: [],
      artifacts: [],
    });
    queryClient.setQueryData(taskKey, runningTask);

    const settled = run({
      status: 'completed',
      outcome: 'completed',
      settledAt: '2026-01-01T00:00:05.000Z',
    });
    const answered = task({ status: 'answered', answeredAt: '2026-01-01T00:00:04.000Z' });
    applyWorkflowRunsWatchFrame(
      queryClient,
      ORG_ID,
      runFrame({ type: 'settled', run: settled, humanTask: answered }),
    );

    expect(queryClient.getQueryData<WorkflowRun[]>(listKey)?.[0]).toEqual(settled);
    expect(queryClient.getQueryData<GetWorkflowRunResponse>(detailKey)).toMatchObject({
      run: settled,
      humanTasks: [answered],
    });
    expect(queryClient.getQueryData<WorkflowHumanTask>(taskKey)?.status).toBe('answered');
    expect(counters).toEqual({ invalidations: 0, fetches: 0 });
  });

  test('run frame respects cached list filters and removes runs that stop matching', () => {
    const { queryClient } = guardedClient();
    const runningFilter = workflowRunsQueryKey(ORG_ID, { status: 'running', limit: 50 });
    const allFilter = workflowRunsQueryKey(ORG_ID, { limit: 50 });
    const running = run({ status: 'running' });
    queryClient.setQueryData(runningFilter, [running]);
    queryClient.setQueryData(allFilter, [running]);

    const completed = run({ status: 'completed', outcome: 'completed' });
    applyWorkflowRunsWatchFrame(queryClient, ORG_ID, runFrame({ run: completed }));

    expect(queryClient.getQueryData<WorkflowRun[]>(runningFilter)).toEqual([]);
    expect(queryClient.getQueryData<WorkflowRun[]>(allFilter)?.[0]?.status).toBe('completed');
  });

  test('delete mutation helper removes definition caches directly without refetching', () => {
    const { queryClient, counters } = guardedClient();
    const current = definition();
    queryClient.setQueryData(workflowsQueryKey(ORG_ID), [current]);
    queryClient.setQueryData(workflowQueryKey(ORG_ID, WORKFLOW_ID), current);
    queryClient.setQueryData(workflowVersionsQueryKey(ORG_ID, WORKFLOW_ID), [version()]);

    applyWorkflowDeletedMutation(
      queryClient,
      ORG_ID,
      WORKFLOW_ID,
      '2026-01-01T00:00:03.000Z',
    );

    expect(queryClient.getQueryData<WorkflowDefinition[]>(workflowsQueryKey(ORG_ID))).toEqual([]);
    expect(queryClient.getQueryData(workflowQueryKey(ORG_ID, WORKFLOW_ID))).toBeUndefined();
    expect(
      queryClient.getQueryData(workflowVersionsQueryKey(ORG_ID, WORKFLOW_ID)),
    ).toBeUndefined();
    expect(counters).toEqual({ invalidations: 0, fetches: 0 });
  });

  test('dialog-style mutation helpers insert mutation responses into caches directly', () => {
    const { queryClient, counters } = guardedClient();
    queryClient.setQueryData(workflowsQueryKey(ORG_ID), []);
    queryClient.setQueryData(workflowVersionsQueryKey(ORG_ID, WORKFLOW_ID), []);
    const draft = version();
    const created = definition({ draftVersionId: VERSION_ID, draft });
    applyWorkflowDefinitionMutation(queryClient, ORG_ID, created, { action: 'created' });
    expect(queryClient.getQueryData<WorkflowDefinition[]>(workflowsQueryKey(ORG_ID))).toEqual([
      created,
    ]);
    expect(
      queryClient.getQueryData<WorkflowDefinition>(workflowQueryKey(ORG_ID, WORKFLOW_ID)),
    ).toEqual(created);
    expect(
      queryClient.getQueryData<WorkflowVersion[]>(workflowVersionsQueryKey(ORG_ID, WORKFLOW_ID)),
    ).toEqual([draft]);

    const templateKey = [...workflowTemplatesQueryKey(ORG_ID), 'list'] as const;
    queryClient.setQueryData(templateKey, []);
    const createdTemplate = template();
    applyWorkflowTemplateMutation(queryClient, ORG_ID, createdTemplate);
    expect(queryClient.getQueryData<WorkflowTemplate[]>(templateKey)).toEqual([createdTemplate]);
    expect(counters).toEqual({ invalidations: 0, fetches: 0 });
  });

  test('run detail helpers sync stream state, steps and human task responses directly', () => {
    const { queryClient, counters } = guardedClient();
    const listKey = workflowRunsQueryKey(ORG_ID, { limit: 50 });
    const detailKey = workflowRunQueryKey(ORG_ID, RUN_ID);
    queryClient.setQueryData(listKey, [run()]);
    queryClient.setQueryData<GetWorkflowRunResponse>(detailKey, {
      run: run(),
      steps: [step({ status: 'running' })],
      humanTasks: [],
      amendments: [],
      artifacts: [],
    });

    const finishedStep = step({ status: 'ok', output: { ok: true } });
    syncWorkflowRunDetailCache(queryClient, ORG_ID, RUN_ID, {
      run: run({ status: 'running' }),
      steps: [finishedStep],
      humanTasks: [task()],
    });
    expect(queryClient.getQueryData<GetWorkflowRunResponse>(detailKey)).toMatchObject({
      steps: [finishedStep],
      humanTasks: [task()],
    });
    expect(queryClient.getQueryData<WorkflowRun[]>(listKey)?.[0]?.id).toBe(RUN_ID);

    const retriedStep = step({ status: 'queued', currentAttempt: 2 });
    upsertWorkflowStepInRunCache(queryClient, ORG_ID, RUN_ID, retriedStep);
    expect(queryClient.getQueryData<GetWorkflowRunResponse>(detailKey)?.steps[0]).toEqual(
      retriedStep,
    );

    const answered = task({ status: 'answered' });
    applyWorkflowHumanTaskToRunCache(queryClient, ORG_ID, RUN_ID, answered);
    expect(queryClient.getQueryData<GetWorkflowRunResponse>(detailKey)?.humanTasks[0]).toEqual(
      answered,
    );
    expect(counters).toEqual({ invalidations: 0, fetches: 0 });
  });
});
