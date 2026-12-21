import { describe, expect, test } from 'bun:test';
import type {
  CreateWorkflowBody,
  PublishWorkflowBody,
  UpdateWorkflowBody,
} from '@harnesys/contracts';
import { WORKFLOW_STEP_TOOL_POLICY } from '../../application/capability-set.ts';
import { validateToolInput } from '../../application/tool-registry.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import { workflowsCapability } from './index.ts';
import {
  AGENT_ID,
  ctx,
  EXPECTED_TOOLS,
  exportDocument,
  FakePort,
  lastCall,
  READ_TOOLS,
  RUN_ID,
  SCOPE,
  toolOf,
  toolsOf,
  VERSION_ID,
  validSpec,
  WORKFLOW_ID,
} from './tools-test-fixtures.ts';

function expectedSideEffect(name: string): 'read' | 'pure' | 'write' {
  if (READ_TOOLS.has(name)) {
    return 'read';
  }
  if (name === 'workflow_validate') {
    return 'pure';
  }
  return 'write';
}

describe('workflows pack catalog and schemas', () => {
  test('registers exactly the 16 workflow tools in group workflows with metadata', () => {
    const port = new FakePort();
    const created = workflowsCapability.create({
      ports: { workflows: port },
      spec: {},
      scope: SCOPE,
    });
    const tools = created.tools ?? [];
    expect(workflowsCapability.name).toBe('workflows');
    expect(tools.map((entry) => entry.name).sort()).toEqual([...EXPECTED_TOOLS].sort());
    expect(workflowsCapability.meta.tools.map((entry) => entry.name).sort()).toEqual(
      [...EXPECTED_TOOLS].sort(),
    );
    for (const entry of tools) {
      expect(entry.group).toBe('workflows');
      expect(entry.description.length).toBeGreaterThan(40);
      expect(entry.sideEffect).toBe(expectedSideEffect(entry.name));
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
      workflow_list: {
        query: 'audit',
        tag: 'audit',
        status: 'draft',
        sort: 'name_asc',
        limit: 25,
        offset: 10,
        detail: true,
      },
      workflow_get: { workflowId: WORKFLOW_ID, versionId: VERSION_ID },
      workflow_create: {
        name: 'Audit',
        slug: 'audit',
        description: 'desc',
        tags: ['audit'],
        spec: validSpec(),
      },
      workflow_update: { workflowId: WORKFLOW_ID, name: 'Audit 2' },
      workflow_validate: { spec: validSpec() },
      workflow_publish: { workflowId: WORKFLOW_ID, changeNote: 'first' },
      workflow_archive: { workflowId: WORKFLOW_ID, archived: false },
      workflow_run: { workflowId: WORKFLOW_ID, inputs: { target: 'src' }, idempotencyKey: 'run-1' },
      workflow_status: { runId: RUN_ID },
      workflow_events: { runId: RUN_ID, fromSeq: 0, limit: 50 },
      workflow_control: { runId: RUN_ID, action: 'pause', reason: 'user asked' },
      workflow_step_retry: {
        runId: RUN_ID,
        stepPathKey: 'root/agent:verify',
        idempotencyKey: 'retry-1',
      },
      workflow_templates_list: {
        query: 'audit',
        tag: 'audit',
        sort: 'name_desc',
        limit: 25,
        offset: 0,
        detail: true,
      },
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
    expect(validateToolInput(tools.get('workflow_create')?.input, { name: 'Audit' }).ok).toBe(
      false,
    );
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
    expect(validateToolInput(tools.get('workflow_list')?.input, { compact: true }).ok).toBe(false);
    expect(
      validateToolInput(tools.get('workflow_status')?.input, { runId: RUN_ID, bogus: 1 }).ok,
    ).toBe(false);
    expect(
      validateToolInput(tools.get('workflow_events')?.input, { runId: RUN_ID, bogus: 1 }).ok,
    ).toBe(false);
  });
});

describe('definition tools', () => {
  test('workflow_list forwards filters and scope with a paginated envelope', async () => {
    const port = new FakePort();
    const out = await toolOf(port, 'workflow_list').execute(
      { query: 'audit', tag: 'audit', status: 'active' },
      ctx,
    );
    expect(out).toEqual({ items: [], count: 0, total: 0, offset: 0, limit: 50 });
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
    const ok = (await tool.execute({ name: 'Audit', spec: validSpec(), tags: ['audit'] }, ctx)) as {
      definition: unknown;
    };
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
      {
        workflowId: WORKFLOW_ID,
        spec: { meta: { name: 'Broken' }, graph: { nodes: [], edges: [] } },
      },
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
    )) as {
      valid: boolean;
      issues: Array<{ code: string; action?: string; nodeId?: string; path: unknown[] }>;
    };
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
