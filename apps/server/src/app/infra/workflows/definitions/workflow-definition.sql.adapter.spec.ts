import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { CreateWorkflowUseCase } from '../../../application/workflows/definitions/create-workflow.use-case.ts';
import { GetWorkflowUseCase } from '../../../application/workflows/definitions/get-workflow.use-case.ts';
import { ListWorkflowsUseCase } from '../../../application/workflows/definitions/list-workflows.use-case.ts';
import { UpdateWorkflowUseCase } from '../../../application/workflows/definitions/update-workflow.use-case.ts';
import { GetWorkflowVersionUseCase } from '../../../application/workflows/versions/get-workflow-version.use-case.ts';
import { ListWorkflowVersionsUseCase } from '../../../application/workflows/versions/list-workflow-versions.use-case.ts';
import { PublishWorkflowUseCase } from '../../../application/workflows/versions/publish-workflow.use-case.ts';
import {
  WorkflowConflict,
  WorkflowNotFound,
  WorkflowVersionNotFound,
} from '../../../domain/workflow/definition/workflow-definition.error.ts';
import {
  agentSpec,
  createSqliteWorkflowStore,
  minimalSpec,
  type SqliteWorkflowStore,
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
    get: new GetWorkflowUseCase(store.definitions),
    list: new ListWorkflowsUseCase(store.definitions),
    update: new UpdateWorkflowUseCase(store.definitions, store.validator, store.audit),
    listVersions: new ListWorkflowVersionsUseCase(store.definitions),
    getVersion: new GetWorkflowVersionUseCase(store.definitions),
    publish: new PublishWorkflowUseCase(
      store.definitions,
      store.validator,
      store.actors,
      store.audit,
    ),
  };
}

describe('WorkflowDefinitionSqlAdapter on SQLite', () => {
  test('persists definitions and draft/published versions with mapped columns', async () => {
    const ctx = useCases();
    const created = await ctx.create.execute({
      orgId: ctx.orgId,
      principal: ctx.principal,
      body: { name: 'Audit Files', tags: ['audit'], spec: minimalSpec() },
    });
    expect(created.slug).toBe('audit-files');
    expect(created.createdBy?.id).toBe('actor-user-1');
    expect(created.draft?.versionNumber).toBe(1);
    expect(created.draft?.status).toBe('draft');
    expect(created.latestVersionNumber).toBe(1);
    expect(created.versionCount).toBe(1);

    const session = await store.provider.openOrg(ctx.orgId);
    const definitionRow = await session.kysely
      .selectFrom('workflow_definitions')
      .selectAll()
      .where('id', '=', created.id)
      .executeTakeFirstOrThrow();
    expect(definitionRow).toMatchObject({
      org_id: ctx.orgId,
      slug: 'audit-files',
      name: 'Audit Files',
      tags_json: '["audit"]',
      status: 'draft',
      active_version_id: null,
      created_by: 'actor-user-1',
    });
    const versionRow = await session.kysely
      .selectFrom('workflow_versions')
      .selectAll()
      .where('definition_id', '=', created.id)
      .executeTakeFirstOrThrow();
    expect(versionRow).toMatchObject({
      org_id: ctx.orgId,
      version_number: 1,
      status: 'draft',
      published_at: null,
      published_by: null,
      change_note: null,
    });
    expect(JSON.parse(versionRow.spec_json)).toEqual(minimalSpec('Audit Files'));
    const draft = created.draft;
    if (draft === null || draft === undefined) {
      throw new Error('expected draft version');
    }
    expect(versionRow.content_hash).toBe(draft.contentHash);

    const updated = await ctx.update.execute({
      orgId: ctx.orgId,
      workflowId: created.id,
      principal: ctx.principal,
      body: { spec: agentSpec(), tags: ['updated'] },
    });
    expect(updated.draft?.id).toBe(created.draft?.id);
    expect(updated.versionCount).toBe(1);
    expect(updated.draft?.capabilities.agents).toEqual([
      { agentId: '11111111-1111-4111-8111-111111111111', nodeIds: ['ask'] },
    ]);

    const published = await ctx.publish.execute({
      orgId: ctx.orgId,
      workflowId: created.id,
      principal: ctx.principal,
      body: { changeNote: 'first release' },
    });
    expect(published.version.status).toBe('published');
    expect(published.version.changeNote).toBe('first release');
    expect(published.version.publishedBy?.id).toBe('actor-user-1');
    expect(published.definition.status).toBe('active');
    expect(published.definition.activeVersionId).toBe(draft.id);
    expect(published.definition.activeVersion?.id).toBe(draft.id);

    const publishedRow = await session.kysely
      .selectFrom('workflow_versions')
      .selectAll()
      .where('id', '=', published.version.id)
      .executeTakeFirstOrThrow();
    expect(publishedRow.status).toBe('published');
    expect(publishedRow.change_note).toBe('first release');
    expect(publishedRow.published_by).toBe('actor-user-1');
    expect(publishedRow.published_at).toBe(published.version.publishedAt);
    const activeRow = await session.kysely
      .selectFrom('workflow_definitions')
      .selectAll()
      .where('id', '=', created.id)
      .executeTakeFirstOrThrow();
    expect(activeRow.status).toBe('active');
    expect(activeRow.active_version_id).toBe(published.version.id);
  });

  test('keeps published versions immutable and supports rollback as a new version', async () => {
    const ctx = useCases();
    const created = await ctx.create.execute({
      orgId: ctx.orgId,
      principal: ctx.principal,
      body: { name: 'Audit', slug: 'audit', spec: agentSpec() },
    });
    const v1Id = created.draft?.id ?? '';
    const publishedV1 = await ctx.publish.execute({
      orgId: ctx.orgId,
      workflowId: created.id,
      principal: ctx.principal,
      body: {},
    });
    const v1 = publishedV1.version;
    await expect(
      store.definitions.updateDraftVersion(ctx.orgId, created.id, v1Id, {
        spec: minimalSpec(),
        inputSchema: {},
        outputSchema: {},
        capabilities: v1.capabilities,
        contentHash: 'sha256:changed',
        updatedAt: new Date().toISOString(),
      }),
    ).rejects.toBeInstanceOf(WorkflowConflict);

    const edited = await ctx.update.execute({
      orgId: ctx.orgId,
      workflowId: created.id,
      principal: ctx.principal,
      body: { spec: minimalSpec() },
    });
    expect(edited.versionCount).toBe(2);
    expect(edited.draft?.versionNumber).toBe(2);
    expect(edited.activeVersion?.id).toBe(v1Id);
    const stillV1 = await ctx.getVersion.execute({
      orgId: ctx.orgId,
      workflowId: created.id,
      versionId: v1Id,
    });
    expect(stillV1.contentHash).toBe(v1.contentHash);
    expect(stillV1.spec).toEqual(agentSpec());

    const publishedV2 = await ctx.publish.execute({
      orgId: ctx.orgId,
      workflowId: created.id,
      principal: ctx.principal,
      body: {},
    });
    expect(publishedV2.version.versionNumber).toBe(2);
    await expect(
      ctx.publish.execute({
        orgId: ctx.orgId,
        workflowId: created.id,
        principal: ctx.principal,
        body: {},
      }),
    ).rejects.toBeInstanceOf(WorkflowConflict);

    const rolledBack = await ctx.publish.execute({
      orgId: ctx.orgId,
      workflowId: created.id,
      principal: ctx.principal,
      body: { spec: agentSpec(), changeNote: 'rollback as new version' },
    });
    expect(rolledBack.version.versionNumber).toBe(3);
    expect(rolledBack.version.changeNote).toBe('rollback as new version');
    expect(rolledBack.definition.activeVersionId).toBe(rolledBack.version.id);
    const versions = await ctx.listVersions.execute({
      orgId: ctx.orgId,
      workflowId: created.id,
    });
    expect(versions.map((version) => version.versionNumber)).toEqual([3, 2, 1]);
    expect(versions.every((version) => version.status === 'published')).toBe(true);
    expect(versions[0]?.contentHash).not.toBe(versions[1]?.contentHash);
  });

  test('supports slug uniqueness, list filters, lookups and version lookup errors', async () => {
    const ctx = useCases();
    const first = await ctx.create.execute({
      orgId: ctx.orgId,
      principal: ctx.principal,
      body: { name: 'Audit', tags: ['audit'], spec: minimalSpec() },
    });
    const second = await ctx.create.execute({
      orgId: ctx.orgId,
      principal: ctx.principal,
      body: { name: 'Audit', tags: ['ops'], spec: minimalSpec() },
    });
    expect(second.slug).toBe('audit-2');
    await expect(
      ctx.create.execute({
        orgId: ctx.orgId,
        principal: ctx.principal,
        body: { name: 'Other', slug: 'audit', spec: minimalSpec() },
      }),
    ).rejects.toBeInstanceOf(WorkflowConflict);

    const now = new Date().toISOString();
    const draft = first.draft;
    if (draft === null || draft === undefined) {
      throw new Error('expected draft');
    }
    await expect(
      store.definitions.createDefinition(ctx.orgId, {
        id: crypto.randomUUID(),
        slug: first.slug,
        name: 'Duplicate',
        description: '',
        tags: [],
        status: 'draft',
        activeVersionId: null,
        createdBy: null,
        createdAt: now,
        updatedAt: now,
        version: {
          id: crypto.randomUUID(),
          versionNumber: 1,
          status: 'draft',
          spec: draft.spec,
          inputSchema: draft.inputSchema,
          outputSchema: draft.outputSchema,
          capabilities: draft.capabilities,
          contentHash: draft.contentHash,
          publishedAt: null,
          createdAt: now,
        },
      }),
    ).rejects.toBeInstanceOf(WorkflowConflict);

    await ctx.publish.execute({
      orgId: ctx.orgId,
      workflowId: first.id,
      principal: ctx.principal,
      body: {},
    });
    const all = await ctx.list.execute({ orgId: ctx.orgId, query: {} });
    expect(all).toHaveLength(2);
    const byQuery = await ctx.list.execute({
      orgId: ctx.orgId,
      query: { query: 'audit-2' },
    });
    expect(byQuery.map((item) => item.id)).toEqual([second.id]);
    const byTag = await ctx.list.execute({
      orgId: ctx.orgId,
      query: { tag: 'ops' },
    });
    expect(byTag.map((item) => item.id)).toEqual([second.id]);
    const active = await ctx.list.execute({
      orgId: ctx.orgId,
      query: { status: 'active' },
    });
    expect(active.map((item) => item.id)).toEqual([first.id]);

    expect((await ctx.get.execute({ orgId: ctx.orgId, workflowId: first.id })).id).toBe(first.id);
    expect(await store.definitions.findDefinitionBySlug(ctx.orgId, 'audit')).not.toBeNull();
    expect(await store.definitions.getDefinition(ctx.orgId, crypto.randomUUID())).toBeNull();
    const version = await ctx.getVersion.execute({
      orgId: ctx.orgId,
      workflowId: first.id,
      versionId: draft.id,
    });
    expect(version.id).toBe(draft.id);
    expect((await store.definitions.getVersionById(ctx.orgId, draft.id))?.id).toBe(draft.id);
    expect(await store.definitions.getVersionById(ctx.orgId, crypto.randomUUID())).toBeNull();
    expect(await store.definitions.getVersion(ctx.orgId, first.id, crypto.randomUUID())).toBeNull();

    await expect(
      ctx.get.execute({ orgId: ctx.orgId, workflowId: crypto.randomUUID() }),
    ).rejects.toBeInstanceOf(WorkflowNotFound);
    await expect(
      ctx.getVersion.execute({
        orgId: ctx.orgId,
        workflowId: first.id,
        versionId: crypto.randomUUID(),
      }),
    ).rejects.toBeInstanceOf(WorkflowVersionNotFound);
    await expect(
      ctx.listVersions.execute({ orgId: ctx.orgId, workflowId: crypto.randomUUID() }),
    ).rejects.toBeInstanceOf(WorkflowNotFound);
  });
});
