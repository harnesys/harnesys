import type {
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

export const ORG_ID = 'org-1';
export const WORKFLOW_ID = 'wf-1';
export const VERSION_ID = 'ver-1';
export const RUN_ID = 'run-1';

export const spec: WorkflowSpec = {
  schemaVersion: 1,
  meta: { name: 'Audit', tags: [] },
  inputs: {},
  outputs: {},
  phases: [],
  graph: { nodes: [], edges: [] },
};

export function definition(overrides: Partial<WorkflowDefinition> = {}): WorkflowDefinition {
  return {
    id: WORKFLOW_ID,
    orgId: ORG_ID,
    slug: 'audit',
    name: 'Audit',
    description: 'Audit files',
    tags: ['audit'],
    status: 'draft',
    activeVersionId: null,
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:01.000Z',
    ...overrides,
  };
}

export function version(
  id = VERSION_ID,
  overrides: Partial<WorkflowVersion> = {},
): WorkflowVersion {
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

export function run(overrides: Partial<WorkflowRun> = {}): WorkflowRun {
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
    archivedAt: null,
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

export function step(overrides: Partial<WorkflowStep> = {}): WorkflowStep {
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

export function task(overrides: Partial<WorkflowHumanTask> = {}): WorkflowHumanTask {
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

export function template(overrides: Partial<WorkflowTemplate> = {}): WorkflowTemplate {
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

export function frame(
  overrides: Partial<EventsWatchWorkflowsFrame> = {},
): EventsWatchWorkflowsFrame {
  return {
    orgId: ORG_ID,
    kind: 'definition',
    action: 'updated',
    workflowId: WORKFLOW_ID,
    updatedAt: '2026-01-01T00:00:01.000Z',
    ...overrides,
  };
}

export function runFrame(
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

export function guardedClient(): {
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
