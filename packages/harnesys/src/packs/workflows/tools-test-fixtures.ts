import type {
  ControlWorkflowRunBody,
  CreateWorkflowBody,
  ImportWorkflowBody,
  InstantiateWorkflowTemplateBody,
  ListWorkflowsQuery,
  ListWorkflowTemplatesQuery,
  PublishWorkflowBody,
  RetryWorkflowRunBody,
  RetryWorkflowStepBody,
  StartWorkflowRunBody,
  UpdateWorkflowBody,
  WorkflowDefinition,
  WorkflowExportDocument,
  WorkflowSpec,
  WorkflowTemplate,
  WorkflowVersion,
} from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { workflowsCapability } from './index.ts';
import type { WorkflowRunEventsQuery, WorkflowsPackPort } from './port.ts';

export const ctx = {} as ToolContext;
export const SCOPE: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  sourceIds: [],
  threadId: 'thread-1',
};
export const AGENT_ID = '11111111-1111-4111-8111-111111111111';
export const WORKFLOW_ID = '22222222-2222-4222-8222-222222222222';
export const VERSION_ID = '33333333-3333-4333-8333-333333333333';
export const RUN_ID = '44444444-4444-4444-8444-444444444444';

export const EXPECTED_TOOLS = [
  'workflow_list',
  'workflow_get',
  'workflow_create',
  'workflow_update',
  'workflow_validate',
  'workflow_publish',
  'workflow_archive',
  'workflow_run',
  'workflow_status',
  'workflow_events',
  'workflow_control',
  'workflow_step_retry',
  'workflow_templates_list',
  'workflow_template_instantiate',
  'workflow_export',
  'workflow_import',
];

export const READ_TOOLS = new Set([
  'workflow_list',
  'workflow_get',
  'workflow_status',
  'workflow_events',
  'workflow_templates_list',
  'workflow_export',
]);

export function validSpec(): WorkflowSpec {
  return {
    schemaVersion: 1,
    meta: { name: 'Audit', tags: [] },
    inputs: {},
    outputs: {},
    phases: [],
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'work', type: 'agent', prompt: 'Do work', agentId: AGENT_ID },
        { id: 'done', type: 'end' },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'work' },
        { id: 'e2', from: 'work', fromHandle: 'out', to: 'done' },
      ],
    },
  };
}

function definition(): WorkflowDefinition {
  return {
    id: WORKFLOW_ID,
    orgId: '55555555-5555-4555-8555-555555555555',
    slug: 'audit',
    name: 'Audit',
    description: '',
    tags: [],
    status: 'draft',
    activeVersionId: null,
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

export function workflowDefinition(
  overrides: Partial<WorkflowDefinition> = {},
): WorkflowDefinition {
  return { ...definition(), ...overrides };
}

export function workflowVersion(overrides: Partial<WorkflowVersion> = {}): WorkflowVersion {
  return { ...version(), ...overrides };
}

function run(): unknown {
  return {
    id: RUN_ID,
    orgId: 'org-1',
    definitionId: WORKFLOW_ID,
    versionId: VERSION_ID,
    origin: 'thread',
    initiator: null,
    status: 'queued',
    outcome: null,
    inputs: {},
    usage: {
      usd: 0,
      tokens: 0,
      steps: 0,
      agentCalls: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    startedAt: null,
    settledAt: null,
  };
}

function version(): WorkflowVersion {
  return {
    id: VERSION_ID,
    definitionId: WORKFLOW_ID,
    versionNumber: 1,
    status: 'published',
    spec: validSpec(),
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
    contentHash: 'v1:abc',
    publishedAt: '2026-01-01T00:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

export function exportDocument(spec: WorkflowSpec = validSpec()): WorkflowExportDocument {
  return {
    format: 'harnesys.workflow',
    version: 1,
    exportedAt: '2026-01-01T00:00:00.000Z',
    definition: definition(),
    versions: [{ ...version(), spec }],
    dependencies: [],
  };
}

export class FakePort implements WorkflowsPackPort {
  calls: Array<{ method: string; args: unknown[] }> = [];
  workflowItems: WorkflowDefinition[] = [];
  templateItems: WorkflowTemplate[] = [];
  workflowById = new Map<string, WorkflowDefinition>();
  workflowVersionById = new Map<string, WorkflowVersion>();
  failWorkflowLookup = false;

  private record(method: string, args: unknown[]): void {
    this.calls.push({ method, args });
  }

  async listWorkflows(scope: CapabilityScope, query: ListWorkflowsQuery) {
    this.record('listWorkflows', [scope, query]);
    return { items: this.workflowItems };
  }

  async getWorkflow(scope: CapabilityScope, workflowId: string) {
    this.record('getWorkflow', [scope, workflowId]);
    if (this.failWorkflowLookup) {
      throw new Error(`workflow_not_found: ${workflowId}`);
    }
    return { definition: this.workflowById.get(workflowId) ?? definition() };
  }

  async getWorkflowVersion(scope: CapabilityScope, workflowId: string, versionId: string) {
    this.record('getWorkflowVersion', [scope, workflowId, versionId]);
    const version =
      this.workflowVersionById.get(`${workflowId}:${versionId}`) ??
      workflowVersion({ id: versionId, definitionId: workflowId });
    return { version };
  }

  async createWorkflow(scope: CapabilityScope, body: CreateWorkflowBody) {
    this.record('createWorkflow', [scope, body]);
    return { definition: definition() } as never;
  }

  async updateWorkflow(scope: CapabilityScope, workflowId: string, body: UpdateWorkflowBody) {
    this.record('updateWorkflow', [scope, workflowId, body]);
    return { definition: definition() } as never;
  }

  async publishWorkflow(scope: CapabilityScope, workflowId: string, body: PublishWorkflowBody) {
    this.record('publishWorkflow', [scope, workflowId, body]);
    return { definition: definition(), version: version() } as never;
  }

  async setWorkflowArchived(scope: CapabilityScope, workflowId: string, archived: boolean) {
    this.record('setWorkflowArchived', [scope, workflowId, archived]);
    return { definition: definition(), activeRunIds: [] } as never;
  }

  async startRun(scope: CapabilityScope, body: StartWorkflowRunBody) {
    this.record('startRun', [scope, body]);
    return { run: run() } as never;
  }

  async getRun(scope: CapabilityScope, runId: string) {
    this.record('getRun', [scope, runId]);
    return {
      run: run(),
      steps: [],
      humanTasks: [],
      amendments: [],
      artifacts: [],
    } as never;
  }

  async listRunEvents(scope: CapabilityScope, runId: string, query: WorkflowRunEventsQuery) {
    this.record('listRunEvents', [scope, runId, query]);
    return { runId, events: [], latestSeq: 0, nextFromSeq: null };
  }

  async controlRun(scope: CapabilityScope, runId: string, body: ControlWorkflowRunBody) {
    this.record('controlRun', [scope, runId, body]);
    return { run: run() } as never;
  }

  async retryRun(scope: CapabilityScope, runId: string, body: RetryWorkflowRunBody) {
    this.record('retryRun', [scope, runId, body]);
    return { run: run() } as never;
  }

  async retryStep(
    scope: CapabilityScope,
    runId: string,
    stepPathKey: string,
    body: RetryWorkflowStepBody,
  ) {
    this.record('retryStep', [scope, runId, stepPathKey, body]);
    return { step: { id: 'step-1', pathKey: stepPathKey }, run: run() } as never;
  }

  async listTemplates(scope: CapabilityScope, query: ListWorkflowTemplatesQuery) {
    this.record('listTemplates', [scope, query]);
    return { items: this.templateItems };
  }

  async instantiateTemplate(
    scope: CapabilityScope,
    templateId: string,
    body: InstantiateWorkflowTemplateBody,
  ) {
    this.record('instantiateTemplate', [scope, templateId, body]);
    return { definition: definition() } as never;
  }

  async exportWorkflow(scope: CapabilityScope, workflowId: string, versionId?: string) {
    this.record('exportWorkflow', [scope, workflowId, versionId]);
    return exportDocument();
  }

  async importWorkflow(scope: CapabilityScope, body: ImportWorkflowBody) {
    this.record('importWorkflow', [scope, body]);
    return { definition: definition() } as never;
  }
}

export function toolsOf(port: FakePort): ToolDefinition[] {
  return (
    workflowsCapability.create({
      ports: { workflows: port },
      spec: {},
      scope: SCOPE,
    }).tools ?? []
  );
}

export function toolOf(port: FakePort, name: string): ToolDefinition {
  const found = toolsOf(port).find((entry) => entry.name === name);
  if (found === undefined) {
    throw new Error(`missing tool ${name}`);
  }
  return found;
}

export function lastCall(port: FakePort, method: string): unknown[] {
  const call = [...port.calls].reverse().find((entry) => entry.method === method);
  if (call === undefined) {
    throw new Error(`no call to ${method}`);
  }
  return call.args;
}
