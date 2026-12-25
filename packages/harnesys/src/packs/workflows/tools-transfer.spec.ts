import { describe, expect, test } from 'bun:test';
import type {
  ImportWorkflowBody,
  InstantiateWorkflowTemplateBody,
  WorkflowExportDocument,
  WorkflowSpec,
} from '@harnesys/contracts';
import { validateToolInput } from '../../application/tool-registry.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import { workflowsCapability } from './index.ts';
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
  test('exposes one flat workflow_template tool with an action enum and no old names', () => {
    const port = new FakePort();
    const tool = toolOf(port, 'workflow_template');
    const schema = tool.input as {
      properties?: Record<string, { enum?: string[] }>;
      required?: string[];
    };
    expect(schema).not.toHaveProperty('oneOf');
    expect(schema.properties?.action?.enum).toEqual(['list', 'instantiate']);
    expect(schema.required).toEqual(['action']);
    for (const field of [
      'query',
      'tag',
      'sort',
      'limit',
      'offset',
      'detail',
      'templateId',
      'name',
      'slug',
      'description',
      'tags',
      'specOverride',
    ]) {
      expect(schema.properties).toHaveProperty(field);
    }
    const metaNames = workflowsCapability.meta.tools.map((entry) => entry.name);
    expect(metaNames).toContain('workflow_template');
    for (const suffix of ['templates_list', 'template_instantiate']) {
      expect(metaNames).not.toContain(`workflow_${suffix}`);
    }
    expect(validateToolInput(tool.input, { action: 'list' }).ok).toBe(true);
    expect(
      validateToolInput(tool.input, {
        action: 'instantiate',
        templateId: 'audit-and-verify',
        name: 'Mine',
      }).ok,
    ).toBe(true);
    expect(validateToolInput(tool.input, { action: 'bogus' }).ok).toBe(false);
    expect(validateToolInput(tool.input, {}).ok).toBe(false);
    expect(tool.sideEffect).toBe('write');
    expect(tool.sideEffectFor?.({ action: 'list' })).toBe('read');
    expect(tool.sideEffectFor?.({ action: 'instantiate' })).toBe('write');
  });

  test('workflow_template rejects an unknown action with the valid action list', async () => {
    const port = new FakePort();
    const result = (await toolOf(port, 'workflow_template').execute({ action: 'create' }, ctx)) as {
      error: string;
      code?: string;
    };
    expect(result.error).toContain('unknown action: "create"');
    expect(result.error).toContain('list, instantiate');
    expect(result.code).toBe('workflow_input_invalid');
    expect(port.calls).toHaveLength(0);
  });

  test('workflow_template action list forwards query filters with a paginated envelope', async () => {
    const port = new FakePort();
    const out = await toolOf(port, 'workflow_template').execute(
      { action: 'list', query: 'audit', tag: 'audit' },
      ctx,
    );
    expect(out).toEqual({ items: [], count: 0, total: 0, offset: 0, limit: 50 });
    expect(lastCall(port, 'listTemplates')).toEqual([SCOPE, { query: 'audit', tag: 'audit' }]);
  });

  test('workflow_template action list returns summaries by default and full templates with detail:true', async () => {
    const port = new FakePort();
    port.templateItems = [
      {
        id: 'bundled:audit-and-verify',
        source: 'bundled',
        name: 'Audit and verify',
        description: 'Audit files then verify',
        tags: ['audit'],
        spec: validSpec(),
        updatedAt: '2026-01-02T00:00:00.000Z',
      },
    ];
    const tool = toolOf(port, 'workflow_template');

    const summary = (await tool.execute({ action: 'list' }, ctx)) as {
      items: Array<Record<string, unknown>>;
      count: number;
      total: number;
      offset: number;
      limit: number;
      nextOffset?: number;
    };
    expect(summary.count).toBe(1);
    expect(summary.total).toBe(1);
    expect(summary.offset).toBe(0);
    expect(summary.limit).toBe(50);
    expect(summary.nextOffset).toBeUndefined();
    const row = summary.items[0] ?? {};
    expect(row).not.toHaveProperty('spec');
    expect(row.id).toBe('bundled:audit-and-verify');
    expect(row.source).toBe('bundled');
    expect(row.name).toBe('Audit and verify');
    expect(row.description).toBe('Audit files then verify');
    expect(row.tags).toEqual(['audit']);
    expect(row.updatedAt).toBe('2026-01-02T00:00:00.000Z');
    expect(JSON.stringify(summary)).not.toContain('"spec"');

    const detailed = (await tool.execute({ action: 'list', detail: true }, ctx)) as {
      items: Array<Record<string, unknown>>;
    };
    expect(detailed.items).toHaveLength(1);
    expect(detailed.items[0]?.spec).toBeDefined();
  });

  test('workflow_template action list sorts, paginates and rejects invalid args', async () => {
    const port = new FakePort();
    const template = (
      id: string,
      name: string,
      updatedAt: string,
    ): {
      id: string;
      source: 'bundled';
      name: string;
      description: string;
      tags: string[];
      spec: ReturnType<typeof validSpec>;
      updatedAt: string;
    } => ({
      id,
      source: 'bundled',
      name,
      description: '',
      tags: [],
      spec: validSpec(),
      updatedAt,
    });
    port.templateItems = [
      template('bundled:c', 'Charlie', '2026-01-01T00:00:00.000Z'),
      template('bundled:a', 'alpha', '2026-01-03T00:00:00.000Z'),
      template('bundled:b', 'Bravo', '2026-01-02T00:00:00.000Z'),
    ];
    const tool = toolOf(port, 'workflow_template');

    const firstPage = (await tool.execute({ action: 'list', limit: 2 }, ctx)) as {
      items: Array<{ id: string; name: string }>;
      count: number;
      total: number;
      offset: number;
      limit: number;
      nextOffset?: number;
    };
    expect(firstPage.items.map((item) => item.name)).toEqual(['alpha', 'Bravo']);
    expect(firstPage.count).toBe(2);
    expect(firstPage.total).toBe(3);
    expect(firstPage.offset).toBe(0);
    expect(firstPage.limit).toBe(2);
    expect(firstPage.nextOffset).toBe(2);

    const secondPage = (await tool.execute({ action: 'list', limit: 2, offset: 2 }, ctx)) as {
      items: Array<{ name: string }>;
      count: number;
      total: number;
      nextOffset?: number;
    };
    expect(secondPage.items.map((item) => item.name)).toEqual(['Charlie']);
    expect(secondPage.count).toBe(1);
    expect(secondPage.total).toBe(3);
    expect(secondPage.nextOffset).toBeUndefined();

    const updatedDesc = (await tool.execute({ action: 'list', sort: 'updated_desc' }, ctx)) as {
      items: Array<{ id: string }>;
    };
    expect(updatedDesc.items.map((item) => item.id)).toEqual([
      'bundled:a',
      'bundled:b',
      'bundled:c',
    ]);

    const nameDesc = (await tool.execute({ action: 'list', sort: 'name_desc' }, ctx)) as {
      items: Array<{ name: string }>;
    };
    expect(nameDesc.items.map((item) => item.name)).toEqual(['Charlie', 'Bravo', 'alpha']);

    const beforeInvalid = port.calls.length;
    const badLimit = (await tool.execute({ action: 'list', limit: 201 }, ctx)) as { code: string };
    expect(badLimit.code).toBe('workflow_input_invalid');
    const badSort = (await tool.execute({ action: 'list', sort: 'updated_newest' }, ctx)) as {
      code: string;
    };
    expect(badSort.code).toBe('workflow_input_invalid');
    const badOffset = (await tool.execute({ action: 'list', offset: -1 }, ctx)) as { code: string };
    expect(badOffset.code).toBe('workflow_input_invalid');
    expect(port.calls.length).toBe(beforeInvalid);
  });

  test('workflow_template action instantiate validates specOverride with prefixed paths', async () => {
    const port = new FakePort();
    const tool = toolOf(port, 'workflow_template');
    const broken = (await tool.execute(
      {
        action: 'instantiate',
        templateId: 'audit-and-verify',
        specOverride: { meta: { name: 'Bad' }, graph: { nodes: [], edges: [] } },
      },
      ctx,
    )) as { code: string; issues: Array<{ path: unknown[] }> };
    expect(broken.code).toBe('workflow_validation_failed');
    expect(broken.issues.every((issue) => issue.path[0] === 'specOverride')).toBe(true);
    expect(port.calls.filter((call) => call.method === 'instantiateTemplate')).toHaveLength(0);

    const missingId = (await tool.execute({ action: 'instantiate', templateId: '' }, ctx)) as {
      code: string;
    };
    expect(missingId.code).toBe('workflow_input_invalid');

    await tool.execute(
      {
        action: 'instantiate',
        templateId: 'audit-and-verify',
        name: 'Mine',
        specOverride: validSpec(),
      },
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

  test('workflow_def action export returns the document directly', async () => {
    const port = new FakePort();
    const out = await toolOf(port, 'workflow_def').execute(
      { action: 'export', workflowId: WORKFLOW_ID, versionId: VERSION_ID },
      ctx,
    );
    expect((out as WorkflowExportDocument).format).toBe('harnesys.workflow');
    expect(lastCall(port, 'exportWorkflow')).toEqual([SCOPE, WORKFLOW_ID, VERSION_ID]);
  });

  test('workflow_def action import parses the document and validates embedded specs', async () => {
    const port = new FakePort();
    const tool = toolOf(port, 'workflow_def');
    const ok = (await tool.execute(
      {
        action: 'import',
        document: exportDocument(),
        agentMapping: { [AGENT_ID]: AGENT_ID },
        overwrite: true,
      },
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
      { action: 'import', document: exportDocument(cyclicSpec) },
      ctx,
    )) as {
      code: string;
      issues: Array<{ code: string; path: unknown[] }>;
    };
    expect(broken.code).toBe('workflow_validation_failed');
    const cycle = broken.issues.find((issue) => issue.code === 'graph_cycle');
    expect(cycle).toBeDefined();
    expect(cycle?.path.slice(0, 4)).toEqual(['document', 'versions', 0, 'spec']);
    expect(port.calls.length).toBe(before);

    const badDocument = (await tool.execute(
      { action: 'import', document: { format: 'nope' } },
      ctx,
    )) as {
      code: string;
    };
    expect(badDocument.code).toBe('workflow_input_invalid');
  });
});
