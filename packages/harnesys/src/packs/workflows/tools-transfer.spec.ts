import { describe, expect, test } from 'bun:test';
import type {
  ImportWorkflowBody,
  InstantiateWorkflowTemplateBody,
  WorkflowExportDocument,
  WorkflowSpec,
} from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import {
  AGENT_ID,
  ctx,
  exportDocument,
  FakePort,
  lastCall,
  SCOPE,
  toolOf,
  VERSION_ID,
  validSpec,
  WORKFLOW_ID,
} from './tools-test-fixtures.ts';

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
    const broken = (await tool.execute({ document: exportDocument(cyclicSpec) }, ctx)) as {
      code: string;
      issues: Array<{ code: string; path: unknown[] }>;
    };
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
