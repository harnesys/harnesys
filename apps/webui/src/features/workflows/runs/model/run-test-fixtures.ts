import type {
  WorkflowAttempt,
  WorkflowGraph,
  WorkflowHumanTask,
  WorkflowRun,
  WorkflowSpec,
  WorkflowStep,
  WorkflowStepStatus,
} from '@harnesys/contracts';

export const ORG_ID = '44444444-4444-4444-8444-444444444444';
export const WORKFLOW_ID = '22222222-2222-4222-8222-222222222222';
export const VERSION_ID = '33333333-3333-4333-8333-333333333333';
export const RUN_ID = '55555555-5555-4555-8555-555555555555';
export const STEP_ID = '66666666-6666-4666-8666-666666666666';

export function makeGraph(extra?: Partial<WorkflowGraph>): WorkflowGraph {
  return {
    nodes: [
      { id: 'start', type: 'start' },
      {
        id: 'work',
        type: 'agent',
        prompt: 'Do work',
        agentId: '11111111-1111-4111-8111-111111111111',
      },
      { id: 'done', type: 'end' },
    ],
    edges: [
      { id: 'e-start', from: 'start', fromHandle: 'out', to: 'work' },
      { id: 'e-work', from: 'work', fromHandle: 'out', to: 'done' },
    ],
    ...extra,
  };
}

export function makeSpec(): WorkflowSpec {
  return {
    schemaVersion: 1,
    meta: { name: 'Audit', tags: [] },
    inputs: { type: 'object', properties: {} },
    outputs: { type: 'object', properties: {} },
    phases: [],
    graph: makeGraph(),
  };
}

export function makeRun(overrides: Partial<WorkflowRun> = {}): WorkflowRun {
  return {
    id: RUN_ID,
    orgId: ORG_ID,
    definitionId: WORKFLOW_ID,
    versionId: VERSION_ID,
    definitionName: 'Audit',
    versionNumber: 1,
    origin: 'ui',
    initiator: null,
    status: 'running',
    outcome: null,
    archivedAt: null,
    inputs: {},
    outputs: null,
    usage: {
      usd: 0.12,
      tokens: 1200,
      steps: 1,
      agentCalls: 1,
      cacheReadTokens: 100,
      cacheWriteTokens: 20,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    startedAt: '2026-01-01T00:00:01.000Z',
    settledAt: null,
    ...overrides,
  };
}

export function makeStep(overrides: Partial<WorkflowStep> = {}): WorkflowStep {
  const status: WorkflowStepStatus = overrides.status ?? 'running';
  return {
    id: STEP_ID,
    runId: RUN_ID,
    pathKey: 'root/agent:work',
    nodeId: 'work',
    nodeType: 'agent',
    status,
    currentAttempt: 1,
    inputHash: 'hash',
    input: { prompt: 'hello' },
    output: null,
    artifactRefs: [],
    startedAt: '2026-01-01T00:00:02.000Z',
    settledAt: null,
    ...overrides,
  };
}

export function makeAttempt(overrides: Partial<WorkflowAttempt> = {}): WorkflowAttempt {
  return {
    id: '77777777-7777-4777-8777-777777777777',
    stepId: STEP_ID,
    attempt: 1,
    status: 'running',
    costUsd: 0.05,
    tokens: 500,
    cacheReadTokens: 10,
    cacheWriteTokens: 5,
    startedAt: '2026-01-01T00:00:02.000Z',
    settledAt: null,
    ...overrides,
  };
}

export function makeTask(overrides: Partial<WorkflowHumanTask> = {}): WorkflowHumanTask {
  return {
    id: '88888888-8888-4888-8888-888888888888',
    orgId: ORG_ID,
    runId: RUN_ID,
    stepId: STEP_ID,
    pathKey: 'root/agent:work',
    kind: 'approval',
    schema: null,
    payload: { title: 'Approve work', allowAttachments: false },
    status: 'pending',
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}
