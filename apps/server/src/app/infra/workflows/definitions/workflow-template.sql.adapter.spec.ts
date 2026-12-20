import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { WorkflowTemplate } from '@harnesys/contracts';
import { CreateWorkflowUseCase } from '../../../application/workflows/definitions/create-workflow.use-case.ts';
import { CreateWorkflowTemplateUseCase } from '../../../application/workflows/templates/create-workflow-template.use-case.ts';
import { InstantiateWorkflowTemplateUseCase } from '../../../application/workflows/templates/instantiate-workflow-template.use-case.ts';
import { ListWorkflowTemplatesUseCase } from '../../../application/workflows/templates/list-workflow-templates.use-case.ts';
import { WorkflowConflict } from '../../../domain/workflow/definition/workflow-definition.error.ts';
import { BundledWorkflowTemplatesPort } from '../../../domain/workflow/definition/workflow-template.repository.port.ts';
import {
  agentSpec,
  createSqliteWorkflowStore,
  minimalSpec,
  type SqliteWorkflowStore,
  testPrincipal,
} from './workflow-sql.test-fixtures.ts';

class EmptyBundledTemplates extends BundledWorkflowTemplatesPort {
  override async list(): Promise<WorkflowTemplate[]> {
    return [];
  }
}

let store: SqliteWorkflowStore;

beforeEach(() => {
  store = createSqliteWorkflowStore();
});

afterEach(() => {
  store.close();
});

function useCases() {
  const orgId = store.orgId;
  const principal = testPrincipal(orgId);
  return {
    orgId,
    principal,
    createTemplate: new CreateWorkflowTemplateUseCase(
      store.templates,
      store.validator,
      store.actors,
      store.audit,
    ),
    listTemplates: new ListWorkflowTemplatesUseCase(store.templates, new EmptyBundledTemplates()),
    createWorkflow: new CreateWorkflowUseCase(
      store.definitions,
      store.validator,
      store.actors,
      store.audit,
    ),
    instantiate: new InstantiateWorkflowTemplateUseCase(
      store.definitions,
      store.templates,
      new EmptyBundledTemplates(),
      store.validator,
      store.actors,
      store.audit,
    ),
  };
}

describe('WorkflowTemplateSqlAdapter on SQLite', () => {
  test('creates, lists and instantiates org templates', async () => {
    const ctx = useCases();
    const created = await ctx.createTemplate.execute({
      orgId: ctx.orgId,
      principal: ctx.principal,
      body: {
        name: 'My Audit',
        description: 'custom',
        tags: ['audit', 'mine'],
        spec: minimalSpec('My Audit'),
      },
    });
    expect(created.source).toBe('org');
    expect(created.createdBy?.id).toBe('actor-user-1');
    expect(created.createdAt).toBeDefined();
    expect(created.updatedAt).toBeDefined();

    const session = await store.provider.openOrg(ctx.orgId);
    const row = await session.kysely
      .selectFrom('workflow_templates')
      .selectAll()
      .where('id', '=', created.id)
      .executeTakeFirstOrThrow();
    expect(row).toMatchObject({
      org_id: ctx.orgId,
      name: 'My Audit',
      tags_json: '["audit","mine"]',
      created_by: 'actor-user-1',
    });
    expect(JSON.parse(row.spec_json)).toEqual(minimalSpec('My Audit'));

    const all = await ctx.listTemplates.execute({ orgId: ctx.orgId, query: {} });
    expect(all.map((template) => template.id)).toEqual([created.id]);
    const filtered = await ctx.listTemplates.execute({
      orgId: ctx.orgId,
      query: { query: 'custom', tag: 'mine' },
    });
    expect(filtered.map((template) => template.id)).toEqual([created.id]);
    const missing = await ctx.listTemplates.execute({
      orgId: ctx.orgId,
      query: { tag: 'other' },
    });
    expect(missing).toEqual([]);

    const loaded = await store.templates.getTemplate(ctx.orgId, created.id);
    expect(loaded?.name).toBe('My Audit');
    expect(await store.templates.getTemplate(ctx.orgId, crypto.randomUUID())).toBeNull();

    const instantiated = await ctx.instantiate.execute({
      orgId: ctx.orgId,
      templateId: created.id,
      principal: ctx.principal,
      body: { name: 'Custom audit', slug: 'custom-audit', specOverride: agentSpec() },
    });
    expect(instantiated.slug).toBe('custom-audit');
    expect(instantiated.status).toBe('draft');
    expect(instantiated.draft?.versionNumber).toBe(1);
    expect(instantiated.draft?.capabilities.agents).toHaveLength(1);
  });

  test('maps duplicate template ids to a domain conflict', async () => {
    const ctx = useCases();
    const now = new Date().toISOString();
    const record = {
      id: crypto.randomUUID(),
      name: 'Template',
      description: '',
      tags: [],
      spec: minimalSpec(),
      createdBy: null,
      createdAt: now,
      updatedAt: now,
    };
    const first = await store.templates.createTemplate(ctx.orgId, record);
    expect(first.id).toBe(record.id);
    await expect(
      store.templates.createTemplate(ctx.orgId, { ...record, name: 'Duplicate' }),
    ).rejects.toBeInstanceOf(WorkflowConflict);
    await expect(
      ctx.createWorkflow.execute({
        orgId: ctx.orgId,
        principal: ctx.principal,
        body: { name: 'Workflow', spec: minimalSpec() },
      }),
    ).resolves.toBeDefined();
  });
});
