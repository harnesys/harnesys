import { describe, expect, test } from 'bun:test';
import type {
  ControlWorkflowRunBody,
  CreateWorkflowBody,
  ImportWorkflowBody,
  InstantiateWorkflowTemplateBody,
  ListWorkflowTemplatesQuery,
  ListWorkflowsQuery,
  PublishWorkflowBody,
  RetryWorkflowRunBody,
  RetryWorkflowStepBody,
  StartWorkflowRunBody,
  UpdateWorkflowBody,
  WorkflowExportDocument,
  WorkflowSpec,
} from '@harnesys/contracts';
import { WORKFLOW_STEP_TOOL_POLICY } from '../../application/capability-set.ts';
import { validateToolInput } from '../../application/tool-registry.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { WorkflowPackError } from './errors.ts';
import type { WorkflowRunEventsQuery, WorkflowsPackPort } from './port.ts';
import { workflowsCapability } from './index.ts';

const ctx = {} as ToolContext;
const SCOPE: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  sourceIds: [],
  threadId: 'thread-1',
};
const AGENT_ID = '11111111-1111-4111-8111-111111111111';
const WORKFLOW_ID = '22222222-2222-4222-8222-222222222222';
const VERSION_ID = '33333333-3333-4333-8333-333333333333';
const RUN_ID = '44444444-4444-4444-8444-444444444444';

const EXPECTED_TOOLS = [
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

const READ_TOOLS = new Set([
  'workflow_list',
  'workflow_get',
  'workflow_status',
  'workflow_events',
  'workflow_templates_list',
  'workflow_export',
]);

function validSpec(): WorkflowSpec {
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

function definition(): unknown {
  return {
    id: WORKFLOW_ID,
    orgId: '55555555-5555-4555-8555-555555555555',
    slug: 'audit',
    name: 'Audit',
    description: '',
    tags: [],
    status: 'draft',
    activeVersionId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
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

function version(): unknown {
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

function exportDocument(spec: WorkflowSpec = validSpec()): WorkflowExportDocument {
  return {
    format: 'harnesys.workflow',
    version: 1,
    exportedAt: '2026-01-01T00:00:00.000Z',
    definition: definition() as WorkflowExportDocument['definition'],
    versions: [
      {
        ...(version() as Record<string, unknown>),
        spec,
      } as unknown as WorkflowExportDocument['versions'][number],
    ],
    dependencies: [],
  };
}

class FakePort implements WorkflowsPackPort {
  calls: Array<{ method: string; args: unknown[] }> = [];

  private record(method: string, args: unknown[]): void {
    this.calls.push({ method, args });
  }

  async listWorkflows(scope: CapabilityScope, query: ListWorkflowsQuery) {
    this.record('listWorkflows', [scope, query]);
    return { items: [] };
  }

  async getWorkflow(scope: CapabilityScope, workflowId: string) {
    this.record('getWorkflow', [scope, workflowId]);
    return { definition: definition() } as never;
  }

  async getWorkflowVersion(scope: CapabilityScope, workflowId: string, versionId: string) {
    this.record('getWorkflowVersion', [scope, workflowId, versionId]);
    return { version: { id: versionId } } as never;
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
    return { definition: definition() } as never;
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
    return { items: [] };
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

function toolsOf(port: FakePort): ToolDefinition[] {
  return (
    workflowsCapability.create({
      ports: { workflows: port },
      spec: {},
      scope: SCOPE,
    }).tools ?? []
  );
}

function toolOf(port: FakePort, name: string): ToolDefinition {
  const found = toolsOf(port).find((entry) => entry.name === name);
  if (found === undefined) {
    throw new Error(`missing tool ${name}`);
  }
  return found;
}

function lastCall(port: FakePort, method: string): unknown[] {
  const call = [...port.calls].reverse().find((entry) => entry.method === method);
  if (call === undefined) {
    throw new Error(`no call to ${method}`);
  }
  return call.args;
}

describe('workflows pack catalog and schemas', () => {
  test('registers exactly the 16 workflow tools in group workflows with metadata', () => {
    const port = new FakePort();
    const created = workflowsCapability.create({ ports: { workflows: port }, spec: {}, scope: SCOPE });
    const tools = created.tools ?? [];
    expect(workflowsCapability.name).toBe('workflows');
    expect(tools.map((entry) => entry.name).sort()).toEqual([...EXPECTED_TOOLS].sort());
    expect(workflowsCapability.meta.tools.map((entry) => entry.name).sort()).toEqual(
      [...EXPECTED_TOOLS].sort(),
    );
    for (const entry of tools) {
      expect(entry.group).toBe('workflows');
      expect(entry.description.length).toBeGreaterThan(40);
      expect(entry.sideEffect).toBe(READ_TOOLS.has(entry.name) ? 'read' : entry.name === 'workflow_validate' ? 'pure' : 'write');
    }
    expect(created.instructions).toContain('workflow-authoring');
  });

  test('workflow tools are classified for the workflow-step sandbox policy', () => {
    expect(WORKFLOW_STEP_TOOL_POLICY.denyPacks).toContain('workflows');
    for (const name of EXPECTED_TOOLS) {
      expect(WORKFLOW_STEP_TOOL_POLICY.denyTools).toContain(name);
    }
  });

  test('contract-derived input schemas accept valid samples and reject invalid shapes', () => {
    const port = new FakePort();
    const tools = new Map(toolsOf(port).map((entry) => [entry.name, entry]));
    const validSamples: Record<string, unknown> = {
      workflow_list: { query: 'audit', tag: 'audit', status: 'draft' },
      workflow_get: { workflowId: WORKFLOW_ID, versionId: VERSION_ID },
      workflow_create: { name: 'Audit', slug: 'audit', description: 'desc', tags: ['audit'], spec: validSpec() },
      workflow_update: { workflowId: WORKFLOW_ID, name: 'Audit 2' },
      workflow_validate: { spec: validSpec() },
      workflow_publish: { workflowId: WORKFLOW_ID, changeNote: 'first' },
      workflow_archive: { workflowId: WORKFLOW_ID, archived: false },
      workflow_run: { workflowId: WORKFLOW_ID, inputs: { target: 'src' }, idempotencyKey: 'run-1' },
      workflow_status: { runId: RUN_ID },
      workflow_events: { runId: RUN_ID, fromSeq: 0, limit: 50 },
      workflow_control: { runId: RUN_ID, action: 'pause', reason: 'user asked' },
      workflow_step_retry: { runId: RUN_ID, stepPathKey: 'root/agent:verify', idempotencyKey: 'retry-1' },
      workflow_templates_list: { query: 'audit' },
      workflow_template_instantiate: { templateId: 'audit-and-verify', name: 'Mine' },
      workflow_export: { workflowId: WORKFLOW_ID, versionId: VERSION_ID },
      workflow_import: { document: exportDocument(), agentMapping: { [AGENT_ID]: AGENT_ID } },
    };
    for (const name of EXPECTED_TOOLS) {
      const tool = tools.get(name);
      expect(tool).toBeDefined();
      const validation = validateToolInput(tool?.input, validSamples[name]);
      expect(validation.ok).toBe(true);
    }
    expect(validateToolInput(tools.get('workflow_create')?.input, { name: 'Audit' }).ok).toBe(false);
    expect(
      validateToolInput(tools.get('workflow_create')?.input, {
        name: 'Audit',
        spec: { meta: {}, graph: {} },
      }).ok,
    ).toBe(false);
    expect(
      validateToolInput(tools.get('workflow_run')?.input, {
        workflowId: WORKFLOW_ID,
        origin: 'ui',
      }).ok,
    ).toBe(false);
    expect(
      validateToolInput(tools.get('workflow_control')?.input, {
        runId: RUN_ID,
        action: 'explode',
      }).ok,
    ).toBe(false);
  });
});

describe('definition tools', () => {
  test('workflow_list forwards filters and scope', async () => {
    const port = new FakePort();
    const out = await toolOf(port, 'workflow_list').execute(
      { query: 'audit', tag: 'audit', status: 'active' },
      ctx,
    );
    expect(out).toEqual({ items: [] });
    expect(lastCall(port, 'listWorkflows')).toEqual([
      SCOPE,
      { query: 'audit', tag: 'audit', status: 'active' },
    ]);
  });

  test('workflow_get returns definition and optional version', async () => {
    const port = new FakePort();
    const tool = toolOf(port, 'workflow_get');
    const simple = (await tool.execute({ workflowId: WORKFLOW_ID }, ctx)) as {
      definition: unknown;
    };
    expect(simple.definition).toBeDefined();
    expect(port.calls.filter((call) => call.method === 'getWorkflowVersion')).toHaveLength(0);

    const withVersion = (await tool.execute(
      { workflowId: WORKFLOW_ID, versionId: VERSION_ID },
      ctx,
    )) as { definition: unknown; version: { id: string } };
    expect(withVersion.version.id).toBe(VERSION_ID);
    expect(lastCall(port, 'getWorkflowVersion')).toEqual([SCOPE, WORKFLOW_ID, VERSION_ID]);
  });

  test('workflow_create validates the spec before calling the port', async () => {
    const port = new FakePort();
    const tool = toolOf(port, 'workflow_create');
    const ok = (await tool.execute(
      { name: 'Audit', spec: validSpec(), tags: ['audit'] },
      ctx,
    )) as { definition: unknown };
    expect(ok.definition).toBeDefined();
    const [scope, body] = lastCall(port, 'createWorkflow') as [CapabilityScope, CreateWorkflowBody];
    expect(scope).toBe(SCOPE);
    expect(body.name).toBe('Audit');
    expect(body.spec.graph.nodes).toHaveLength(3);

    const before = port.calls.length;
    const broken = (await tool.execute(
      {
        name: 'Broken',
        spec: {
          meta: { name: 'Broken' },
          graph: {
            nodes: [{ id: 'start', type: 'start' }],
            edges: [],
          },
        },
      },
      ctx,
    )) as { error: string; code: string; issues: Array<{ code: string; action?: string }> };
    expect(broken.code).toBe('workflow_validation_failed');
    expect(broken.issues.length).toBeGreaterThan(0);
    expect(broken.issues.every((issue) => typeof issue.action === 'string')).toBe(true);
    expect(port.calls.length).toBe(before);

    const invalidInput = (await tool.execute({ name: '' }, ctx)) as {
      error: string;
      code: string;
      details?: { issues: unknown[] };
    };
    expect(invalidInput.code).toBe('workflow_input_invalid');
    expect(invalidInput.details?.issues.length).toBeGreaterThan(0);
  });

  test('workflow_update rejects empty changes and validates replacement specs', async () => {
    const port = new FakePort();
    const tool = toolOf(port, 'workflow_update');
    const empty = (await tool.execute({ workflowId: WORKFLOW_ID }, ctx)) as {
      error: string;
      code: string;
    };
    expect(empty.code).toBe('workflow_input_invalid');
    expect(empty.error).toContain('at least one of');

    const broken = (await tool.execute(
      { workflowId: WORKFLOW_ID, spec: { meta: { name: 'Broken' }, graph: { nodes: [], edges: [] } } },
      ctx,
    )) as { code: string; issues: unknown[] };
    expect(broken.code).toBe('workflow_validation_failed');
    expect(broken.issues.length).toBeGreaterThan(0);
    expect(port.calls.filter((call) => call.method === 'updateWorkflow')).toHaveLength(0);

    const ok = await tool.execute(
      { workflowId: WORKFLOW_ID, name: 'Renamed', spec: validSpec() },
      ctx,
    );
    expect((ok as { definition: unknown }).definition).toBeDefined();
    const [scope, id, body] = lastCall(port, 'updateWorkflow') as [
      CapabilityScope,
      string,
      UpdateWorkflowBody,
    ];
    expect(scope).toBe(SCOPE);
    expect(id).toBe(WORKFLOW_ID);
    expect(body.name).toBe('Renamed');
  });

  test('workflow_publish rejects an invalid replacement spec and publishes valid requests', async () => {
    const port = new FakePort();
    const tool = toolOf(port, 'workflow_publish');
    const broken = (await tool.execute(
      { workflowId: WORKFLOW_ID, spec: { meta: { name: 'Bad' }, graph: { nodes: [], edges: [] } } },
      ctx,
    )) as { code: string; issues: unknown[] };
    expect(broken.code).toBe('workflow_validation_failed');
    expect(broken.issues.length).toBeGreaterThan(0);
    expect(port.calls.filter((call) => call.method === 'publishWorkflow')).toHaveLength(0);

    const ok = (await tool.execute(
      { workflowId: WORKFLOW_ID, changeNote: 'release', spec: validSpec() },
      ctx,
    )) as { version: unknown };
    expect(ok.version).toBeDefined();
    const [, id, body] = lastCall(port, 'publishWorkflow') as [
      CapabilityScope,
      string,
      PublishWorkflowBody,
    ];
    expect(id).toBe(WORKFLOW_ID);
    expect(body.changeNote).toBe('release');
  });

  test('workflow_archive defaults to archived=true and supports restore', async () => {
    const port = new FakePort();
    const tool = toolOf(port, 'workflow_archive');
    await tool.execute({ workflowId: WORKFLOW_ID }, ctx);
    await tool.execute({ workflowId: WORKFLOW_ID, archived: false }, ctx);
    expect(lastCall(port, 'setWorkflowArchived')).toEqual([SCOPE, WORKFLOW_ID, false]);
    expect(port.calls[0]?.args).toEqual([SCOPE, WORKFLOW_ID, true]);
  });

  test('workflow_validate returns actionable issues for valid and invalid specs', async () => {
    const port = new FakePort();
    const tool = toolOf(port, 'workflow_validate');
    const valid = await tool.execute({ spec: validSpec() }, ctx);
    expect(valid).toEqual({ valid: true, issues: [] });

    const invalid = (await tool.execute(
      {
        spec: {
          meta: { name: 'Missing end' },
          graph: {
            nodes: [
              { id: 'start', type: 'start' },
              { id: 'work', type: 'agent', prompt: 'Do', agentId: AGENT_ID },
            ],
            edges: [{ id: 'e1', from: 'start', fromHandle: 'out', to: 'work' }],
          },
        },
      },
      ctx,
    )) as { valid: boolean; issues: Array<{ code: string; action?: string; nodeId?: string; path: unknown[] }> };
    expect(invalid.valid).toBe(false);
    const issue = invalid.issues.find((entry) => entry.code === 'end_count');
    expect(issue).toBeDefined();
    expect(issue?.action).toBeTruthy();
    expect(invalid.issues.every((entry) => typeof entry.action === 'string')).toBe(true);
    expect(port.calls).toHaveLength(0);

    const warning = (await tool.execute(
      {
        spec: {
          meta: { name: 'Branch warning' },
          graph: {
            nodes: [
              { id: 'start', type: 'start' },
              {
                id: 'route',
                type: 'branch',
                cases: [{ id: 'yes', when: 'inputs.ok' }],
              },
              { id: 'done', type: 'end' },
            ],
            edges: [
              { id: 'e1', from: 'start', fromHandle: 'out', to: 'route' },
              { id: 'e2', from: 'route', fromHandle: 'case:yes', to: 'done' },
            ],
          },
        },
      },
      ctx,
    )) as { valid: boolean; issues: Array<{ code: string; action?: string; severity: string }> };
    expect(warning.valid).toBe(true);
    const branchIssue = warning.issues.find((entry) => entry.code === 'branch_no_default');
    expect(branchIssue?.severity).toBe('warning');
    expect(branchIssue?.action).toContain('default');
  });
});

describe('run tools', () => {
  test('workflow_run injects thread origin and forwards inputs/budget', async () => {
    const port = new FakePort();
    const tool = toolOf(port, 'workflow_run');
    const out = (await tool.execute(
      {
        workflowId: WORKFLOW_ID,
        inputs: { target: 'src' },
        idempotencyKey: 'run-1',
        budget: { maxAgentCalls: 5, onExhaustion: 'error' },
        confirm: true,
      },
      ctx,
    )) as { run: { id: string } };
    expect(out.run.id).toBe(RUN_ID);
    const [scope, body] = lastCall(port, 'startRun') as [CapabilityScope, StartWorkflowRunBody];
    expect(scope).toBe(SCOPE);
    expect(body).toMatchObject({
      workflowId: WORKFLOW_ID,
      inputs: { target: 'src' },
      idempotencyKey: 'run-1',
      confirm: true,
      origin: 'thread',
      originRef: { threadId: 'thread-1' },
    });

    const bad = (await tool.execute({ workflowId: WORKFLOW_ID, origin: 'ui' }, ctx)) as {
      code: string;
    };
    expect(bad.code).toBe('workflow_input_invalid');
  });

  test('workflow_status returns the full run payload', async () => {
    const port = new FakePort();
    const out = (await toolOf(port, 'workflow_status').execute({ runId: RUN_ID }, ctx)) as {
      run: { id: string };
      steps: unknown[];
      humanTasks: unknown[];
    };
    expect(out.run.id).toBe(RUN_ID);
    expect(out.steps).toEqual([]);
    expect(lastCall(port, 'getRun')).toEqual([SCOPE, RUN_ID]);
  });

  test('workflow_events forwards cursor and limit', async () => {
    const port = new FakePort();
    const out = await toolOf(port, 'workflow_events').execute(
      { runId: RUN_ID, fromSeq: 10, limit: 25 },
      ctx,
    );
    expect(out).toEqual({ runId: RUN_ID, events: [], latestSeq: 0, nextFromSeq: null });
    expect(lastCall(port, 'listRunEvents')).toEqual([SCOPE, RUN_ID, { fromSeq: 10, limit: 25 }]);
  });

  test('workflow_control routes control actions and retry payloads', async () => {
    const port = new FakePort();
    const tool = toolOf(port, 'workflow_control');
    await tool.execute({ runId: RUN_ID, action: 'pause', reason: 'hold' }, ctx);
    expect(lastCall(port, 'controlRun')).toEqual([SCOPE, RUN_ID, { action: 'pause', reason: 'hold' }]);

    await tool.execute(
      {
        runId: RUN_ID,
        action: 'retry',
        stepPathKey: 'root/agent:verify',
        input: { retry: true },
        idempotencyKey: 'retry-1',
        reason: 'recover',
      },
      ctx,
    );
    expect(lastCall(port, 'retryRun')).toEqual([
      SCOPE,
      RUN_ID,
      {
        stepPathKey: 'root/agent:verify',
        input: { retry: true },
        idempotencyKey: 'retry-1',
        reason: 'recover',
      },
    ]);
    expect(port.calls.filter((call) => call.method === 'controlRun')).toHaveLength(1);

    const bad = (await tool.execute(
      { runId: RUN_ID, action: 'pause', stepPathKey: 'root/agent:verify' },
      ctx,
    )) as { code: string; error: string };
    expect(bad.code).toBe('workflow_input_invalid');
    expect(bad.error).toContain('retry');
  });

  test('workflow_step_retry forwards pathKey and retry body', async () => {
    const port = new FakePort();
    const out = (await toolOf(port, 'workflow_step_retry').execute(
      {
        runId: RUN_ID,
        stepPathKey: 'root/foreach:audit[2]/agent:verify',
        input: { file: 'a.ts' },
        idempotencyKey: 'step-retry-1',
        restart: true,
        reason: 'bad input',
      },
      ctx,
    )) as { step: { pathKey: string } };
    expect(out.step.pathKey).toBe('root/foreach:audit[2]/agent:verify');
    expect(lastCall(port, 'retryStep')).toEqual([
      SCOPE,
      RUN_ID,
      'root/foreach:audit[2]/agent:verify',
      {
        input: { file: 'a.ts' },
        idempotencyKey: 'step-retry-1',
        restart: true,
        reason: 'bad input',
      },
    ]);
  });
});

describe('template and transfer tools', () => {
  test('workflow_templates_list forwards query filters', async () => {
    const port = new FakePort();
    const out = await toolOf(port, 'workflow_templates_list').execute(
      { query: 'audit', tag: 'audit' },
      ctx,
    );
    expect(out).toEqual({ items: [] });
    expect(lastCall(port, 'listTemplates')).toEqual([SCOPE, { query: 'audit', tag: 'audit' }]);
  });

  test('workflow_template_instantiate validates specOverride with prefixed paths', async () => {
    const port = new FakePort();
    const tool = toolOf(port, 'workflow_template_instantiate');
    const broken = (await tool.execute(
      {
        templateId: 'audit-and-verify',
        specOverride: { meta: { name: 'Bad' }, graph: { nodes: [], edges: [] } },
      },
      ctx,
    )) as { code: string; issues: Array<{ path: unknown[] }> };
    expect(broken.code).toBe('workflow_validation_failed');
    expect(broken.issues.every((issue) => issue.path[0] === 'specOverride')).toBe(true);
    expect(port.calls.filter((call) => call.method === 'instantiateTemplate')).toHaveLength(0);

    const missingId = (await tool.execute({ templateId: '' }, ctx)) as { code: string };
    expect(missingId.code).toBe('workflow_input_invalid');

    await tool.execute(
      { templateId: 'audit-and-verify', name: 'Mine', specOverride: validSpec() },
      ctx,
    );
    const [scope, templateId, body] = lastCall(port, 'instantiateTemplate') as [
      CapabilityScope,
      string,
      InstantiateWorkflowTemplateBody,
    ];
    expect(scope).toBe(SCOPE);
    expect(templateId).toBe('audit-and-verify');
    expect(body.name).toBe('Mine');
    expect(body.specOverride?.meta.name).toBe('Audit');
  });

  test('workflow_export returns the document directly', async () => {
    const port = new FakePort();
    const out = await toolOf(port, 'workflow_export').execute(
      { workflowId: WORKFLOW_ID, versionId: VERSION_ID },
      ctx,
    );
    expect((out as WorkflowExportDocument).format).toBe('harnesys.workflow');
    expect(lastCall(port, 'exportWorkflow')).toEqual([SCOPE, WORKFLOW_ID, VERSION_ID]);
  });

  test('workflow_import parses the document and validates embedded specs', async () => {
    const port = new FakePort();
    const tool = toolOf(port, 'workflow_import');
    const ok = (await tool.execute(
      { document: exportDocument(), agentMapping: { [AGENT_ID]: AGENT_ID }, overwrite: true },
      ctx,
    )) as { definition: unknown };
    expect(ok.definition).toBeDefined();
    const [, body] = lastCall(port, 'importWorkflow') as [CapabilityScope, ImportWorkflowBody];
    expect(body.document.format).toBe('harnesys.workflow');
    expect(body.overwrite).toBe(true);

    const cyclicSpec: WorkflowSpec = {
      ...validSpec(),
      graph: {
        nodes: [
          { id: 'start', type: 'start' },
          { id: 'a', type: 'note', text: 'a', level: 'info' },
          { id: 'b', type: 'note', text: 'b', level: 'info' },
          { id: 'done', type: 'end' },
        ],
        edges: [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'a' },
          { id: 'e2', from: 'a', fromHandle: 'out', to: 'b' },
          { id: 'e3', from: 'b', fromHandle: 'out', to: 'a' },
          { id: 'e4', from: 'b', fromHandle: 'error', to: 'done' },
        ],
      },
    };
    const before = port.calls.length;
    const broken = (await tool.execute(
      { document: exportDocument(cyclicSpec) },
      ctx,
    )) as { code: string; issues: Array<{ code: string; path: unknown[] }> };
    expect(broken.code).toBe('workflow_validation_failed');
    const cycle = broken.issues.find((issue) => issue.code === 'graph_cycle');
    expect(cycle).toBeDefined();
    expect(cycle?.path.slice(0, 4)).toEqual(['document', 'versions', 0, 'spec']);
    expect(port.calls.length).toBe(before);

    const badDocument = (await tool.execute({ document: { format: 'nope' } }, ctx)) as {
      code: string;
    };
    expect(badDocument.code).toBe('workflow_input_invalid');
  });
});

describe('workflow error guard', () => {
  test('surfaces code and action from WorkflowPackError and keeps plain errors as strings', async () => {
    const port = new FakePort();
    port.createWorkflow = async () => {
      throw new WorkflowPackError({
        code: 'workflow_slug_taken',
        message: 'slug "audit" is already used',
        action: 'Call workflow_list and choose another slug.',
      });
    };
    const tool = toolOf(port, 'workflow_create');
    const out = (await tool.execute({ name: 'Audit', spec: validSpec() }, ctx)) as {
      error: string;
      code: string;
      action: string;
    };
    expect(out.code).toBe('workflow_slug_taken');
    expect(out.error).toBe('workflow_slug_taken: slug "audit" is already used');
    expect(out.action).toBe('Call workflow_list and choose another slug.');

    port.createWorkflow = async () => {
      throw new Error('boom');
    };
    const plain = (await toolOf(port, 'workflow_create').execute(
      { name: 'Audit', spec: validSpec() },
      ctx,
    )) as { error: string };
    expect(plain).toEqual({ error: 'boom' });
  });
});
