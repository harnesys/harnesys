import { describe, expect, test } from 'bun:test';
import type {
  CreateWorkflowBody,
  PublishWorkflowBody,
  UpdateWorkflowBody,
} from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import {
  AGENT_ID,
  ctx,
  FakePort,
  lastCall,
  SCOPE,
  toolOf,
  VERSION_ID,
  validSpec,
  WORKFLOW_ID,
} from './tools-test-fixtures.ts';

describe('definition tools', () => {
  test('workflow_def rejects an unknown action and missing action fields without touching the port', async () => {
    const port = new FakePort();
    const tool = toolOf(port, 'workflow_def');
    const unknown = (await tool.execute({ action: 'bogus' }, ctx)) as {
      error: string;
      code: string;
    };
    expect(unknown.code).toBe('workflow_input_invalid');
    expect(unknown.error).toContain('unknown action: "bogus"');
    expect(unknown.error).toContain(
      'list, get, create, update, validate, publish, archive, export, import',
    );

    for (const action of ['get', 'update', 'publish', 'archive', 'export']) {
      const out = (await tool.execute({ action }, ctx)) as { code: string };
      expect(out.code).toBe('workflow_input_invalid');
    }
    for (const action of ['create', 'validate', 'import']) {
      const out = (await tool.execute({ action }, ctx)) as { code: string };
      expect(out.code).toBe('workflow_input_invalid');
    }
    expect(port.calls).toHaveLength(0);
  });

  test('workflow_def action list forwards filters and scope with a paginated envelope', async () => {
    const port = new FakePort();
    const out = await toolOf(port, 'workflow_def').execute(
      { action: 'list', query: 'audit', tag: 'audit', status: 'active' },
      ctx,
    );
    expect(out).toEqual({ items: [], count: 0, total: 0, offset: 0, limit: 50 });
    expect(lastCall(port, 'listWorkflows')).toEqual([
      SCOPE,
      { query: 'audit', tag: 'audit', status: 'active' },
    ]);
  });

  test('workflow_def action get returns definition and optional version', async () => {
    const port = new FakePort();
    const tool = toolOf(port, 'workflow_def');
    const simple = (await tool.execute({ action: 'get', workflowId: WORKFLOW_ID }, ctx)) as {
      definition: unknown;
    };
    expect(simple.definition).toBeDefined();
    expect(port.calls.filter((call) => call.method === 'getWorkflowVersion')).toHaveLength(0);

    const withVersion = (await tool.execute(
      { action: 'get', workflowId: WORKFLOW_ID, versionId: VERSION_ID },
      ctx,
    )) as { definition: unknown; version: { id: string } };
    expect(withVersion.version.id).toBe(VERSION_ID);
    expect(lastCall(port, 'getWorkflowVersion')).toEqual([SCOPE, WORKFLOW_ID, VERSION_ID]);
  });

  test('workflow_def action create validates the spec before calling the port', async () => {
    const port = new FakePort();
    const tool = toolOf(port, 'workflow_def');
    const ok = (await tool.execute(
      { action: 'create', name: 'Audit', spec: validSpec(), tags: ['audit'] },
      ctx,
    )) as {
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
        action: 'create',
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

    const invalidInput = (await tool.execute({ action: 'create', name: '' }, ctx)) as {
      error: string;
      code: string;
      details?: { issues: unknown[] };
    };
    expect(invalidInput.code).toBe('workflow_input_invalid');
    expect(invalidInput.details?.issues.length).toBeGreaterThan(0);
  });

  test('workflow_def action update rejects empty changes and validates replacement specs', async () => {
    const port = new FakePort();
    const tool = toolOf(port, 'workflow_def');
    const empty = (await tool.execute({ action: 'update', workflowId: WORKFLOW_ID }, ctx)) as {
      error: string;
      code: string;
    };
    expect(empty.code).toBe('workflow_input_invalid');
    expect(empty.error).toContain('at least one of');

    const broken = (await tool.execute(
      {
        action: 'update',
        workflowId: WORKFLOW_ID,
        spec: { meta: { name: 'Broken' }, graph: { nodes: [], edges: [] } },
      },
      ctx,
    )) as { code: string; issues: unknown[] };
    expect(broken.code).toBe('workflow_validation_failed');
    expect(broken.issues.length).toBeGreaterThan(0);
    expect(port.calls.filter((call) => call.method === 'updateWorkflow')).toHaveLength(0);

    const ok = await tool.execute(
      { action: 'update', workflowId: WORKFLOW_ID, name: 'Renamed', spec: validSpec() },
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

  test('workflow_def action publish rejects an invalid replacement spec and publishes valid requests', async () => {
    const port = new FakePort();
    const tool = toolOf(port, 'workflow_def');
    const broken = (await tool.execute(
      {
        action: 'publish',
        workflowId: WORKFLOW_ID,
        spec: { meta: { name: 'Bad' }, graph: { nodes: [], edges: [] } },
      },
      ctx,
    )) as { code: string; issues: unknown[] };
    expect(broken.code).toBe('workflow_validation_failed');
    expect(broken.issues.length).toBeGreaterThan(0);
    expect(port.calls.filter((call) => call.method === 'publishWorkflow')).toHaveLength(0);

    const ok = (await tool.execute(
      { action: 'publish', workflowId: WORKFLOW_ID, changeNote: 'release', spec: validSpec() },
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

  test('workflow_def action archive defaults to archived=true and supports restore', async () => {
    const port = new FakePort();
    const tool = toolOf(port, 'workflow_def');
    await tool.execute({ action: 'archive', workflowId: WORKFLOW_ID }, ctx);
    await tool.execute({ action: 'archive', workflowId: WORKFLOW_ID, archived: false }, ctx);
    expect(lastCall(port, 'setWorkflowArchived')).toEqual([SCOPE, WORKFLOW_ID, false]);
    expect(port.calls[0]?.args).toEqual([SCOPE, WORKFLOW_ID, true]);
  });

  test('workflow_def action validate returns actionable issues for valid and invalid specs', async () => {
    const port = new FakePort();
    const tool = toolOf(port, 'workflow_def');
    const valid = await tool.execute({ action: 'validate', spec: validSpec() }, ctx);
    expect(valid).toEqual({ valid: true, issues: [] });

    const invalid = (await tool.execute(
      {
        action: 'validate',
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
        action: 'validate',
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
