import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { CreateWorkflowUseCase } from '../../../application/workflows/definitions/create-workflow.use-case.ts';
import { ExportWorkflowUseCase } from '../../../application/workflows/definitions/export-workflow.use-case.ts';
import { ImportWorkflowUseCase } from '../../../application/workflows/definitions/import-workflow.use-case.ts';
import { PublishWorkflowUseCase } from '../../../application/workflows/versions/publish-workflow.use-case.ts';
import { WorkflowConflict } from '../../../domain/workflow/definition/workflow-definition.error.ts';
import {
  agentSpec,
  createSqliteWorkflowStore,
  minimalSpec,
  type SqliteWorkflowStore,
  subflowSpec,
  TEST_AGENT_ID,
  TEST_AGENT_ID_2,
  testPrincipal,
} from './workflow-sql.test-fixtures.ts';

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
    create: new CreateWorkflowUseCase(
      store.definitions,
      store.validator,
      store.actors,
      store.audit,
    ),
    publish: new PublishWorkflowUseCase(
      store.definitions,
      store.validator,
      store.actors,
      store.audit,
    ),
    exporter: new ExportWorkflowUseCase(store.definitions),
    importer: new ImportWorkflowUseCase(
      store.definitions,
      store.validator,
      store.actors,
      store.audit,
    ),
  };
}

async function createPublished(
  ctx: ReturnType<typeof useCases>,
  name: string,
  slug: string,
  spec = minimalSpec(name),
): Promise<string> {
  const created = await ctx.create.execute({
    orgId: ctx.orgId,
    principal: ctx.principal,
    body: { name, slug, spec },
  });
  await ctx.publish.execute({
    orgId: ctx.orgId,
    workflowId: created.id,
    principal: ctx.principal,
    body: {},
  });
  return created.id;
}

describe('workflow export/import on SQLite', () => {
  test('export includes all versions and resolved subflow dependencies', async () => {
    const ctx = useCases();
    const targetId = await createPublished(ctx, 'Target', 'target');
    const parent = await ctx.create.execute({
      orgId: ctx.orgId,
      principal: ctx.principal,
      body: { name: 'Parent', slug: 'parent', spec: subflowSpec(targetId) },
    });
    await ctx.publish.execute({
      orgId: ctx.orgId,
      workflowId: parent.id,
      principal: ctx.principal,
      body: {},
    });
    const document = await ctx.exporter.execute({
      orgId: ctx.orgId,
      workflowId: parent.id,
    });
    expect(document.format).toBe('harnesys.workflow');
    expect(document.version).toBe(1);
    expect(document.definition.id).toBe(parent.id);
    expect(document.versions).toHaveLength(1);
    expect(document.dependencies).toEqual([
      { workflowId: targetId, slug: 'target', name: 'Target' },
    ]);
  });

  test('imports with agent mapping, preserves published state and supports overwrite', async () => {
    const ctx = useCases();
    const sourceId = await createPublished(
      ctx,
      'Agent flow',
      'agent-flow',
      agentSpec(TEST_AGENT_ID),
    );
    const document = await ctx.exporter.execute({ orgId: ctx.orgId, workflowId: sourceId });
    const { definition: imported } = await ctx.importer.execute({
      orgId: ctx.orgId,
      principal: ctx.principal,
      body: {
        document,
        slug: 'imported-agent',
        agentMapping: { [TEST_AGENT_ID]: TEST_AGENT_ID_2 },
      },
    });
    expect(imported.id).not.toBe(sourceId);
    expect(imported.slug).toBe('imported-agent');
    expect(imported.status).toBe('active');
    expect(imported.activeVersionId).not.toBeNull();
    expect(imported.activeVersion?.capabilities.agents).toEqual([
      { agentId: TEST_AGENT_ID_2, nodeIds: ['ask'] },
    ]);
    expect(imported.activeVersion?.contentHash).not.toBe(document.versions[0]?.contentHash);
    expect(imported.createdBy?.id).toBe('actor-user-1');

    const session = await store.provider.openOrg(ctx.orgId);
    const versionRow = await session.kysely
      .selectFrom('workflow_versions')
      .selectAll()
      .where('definition_id', '=', imported.id)
      .executeTakeFirstOrThrow();
    expect(versionRow.status).toBe('published');
    expect(versionRow.published_by).toBe('actor-user-1');
    expect(versionRow.org_id).toBe(ctx.orgId);
    expect(JSON.parse(versionRow.capabilities_json).agents).toEqual([
      { agentId: TEST_AGENT_ID_2, nodeIds: ['ask'] },
    ]);

    await expect(
      ctx.importer.execute({
        orgId: ctx.orgId,
        principal: ctx.principal,
        body: { document, slug: 'imported-agent' },
      }),
    ).rejects.toBeInstanceOf(WorkflowConflict);
    const { definition: replaced } = await ctx.importer.execute({
      orgId: ctx.orgId,
      principal: ctx.principal,
      body: { document, slug: 'imported-agent', name: 'Replaced', overwrite: true },
    });
    expect(replaced.id).toBe(imported.id);
    expect(replaced.name).toBe('Replaced');
    expect(replaced.activeVersion?.spec.meta.name).toBe('Replaced');
    expect(replaced.versionCount).toBe(1);
    expect(replaced.activeVersionId).not.toBe(imported.activeVersionId);
  });

  test('import keeps a draft-only workflow as draft', async () => {
    const ctx = useCases();
    const created = await ctx.create.execute({
      orgId: ctx.orgId,
      principal: ctx.principal,
      body: { name: 'Draft flow', slug: 'draft-flow', spec: minimalSpec('Draft flow') },
    });
    const document = await ctx.exporter.execute({ orgId: ctx.orgId, workflowId: created.id });
    const { definition: imported } = await ctx.importer.execute({
      orgId: ctx.orgId,
      principal: ctx.principal,
      body: { document, slug: 'draft-copy' },
    });
    expect(imported.status).toBe('draft');
    expect(imported.activeVersionId).toBeNull();
    expect(imported.draft?.status).toBe('draft');
    expect(imported.versionCount).toBe(1);
  });
});
