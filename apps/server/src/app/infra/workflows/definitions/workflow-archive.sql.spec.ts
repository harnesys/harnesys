import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { CreateWorkflowUseCase } from '../../../application/workflows/definitions/create-workflow.use-case.ts';
import { ListWorkflowsUseCase } from '../../../application/workflows/definitions/list-workflows.use-case.ts';
import { SetWorkflowArchiveUseCase } from '../../../application/workflows/definitions/set-workflow-archive.use-case.ts';
import { PublishWorkflowUseCase } from '../../../application/workflows/versions/publish-workflow.use-case.ts';
import {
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
    list: new ListWorkflowsUseCase(store.definitions),
    publish: new PublishWorkflowUseCase(
      store.definitions,
      store.validator,
      store.actors,
      store.audit,
    ),
    setArchive: new SetWorkflowArchiveUseCase(store.definitions, store.audit),
  };
}

describe('workflow definition archive persistence', () => {
  test('archive persists archived_at and list filters archived definitions', async () => {
    const ctx = useCases();
    const created = await ctx.create.execute({
      orgId: ctx.orgId,
      principal: ctx.principal,
      body: { name: 'Audit', spec: minimalSpec() },
    });
    await ctx.publish.execute({
      orgId: ctx.orgId,
      workflowId: created.id,
      principal: ctx.principal,
      body: {},
    });
    const archived = await ctx.setArchive.execute({
      orgId: ctx.orgId,
      workflowId: created.id,
      principal: ctx.principal,
      archived: true,
    });
    expect(archived.status).toBe('archived');
    expect(archived.archivedAt).not.toBeNull();
    const session = await store.provider.openOrg(ctx.orgId);
    const archivedRow = await session.kysely
      .selectFrom('workflow_definitions')
      .selectAll()
      .where('id', '=', created.id)
      .executeTakeFirstOrThrow();
    expect(archivedRow.status).toBe('archived');
    expect(archivedRow.archived_at).toBe(archived.archivedAt);
    expect(await ctx.list.execute({ orgId: ctx.orgId, query: {} })).toEqual([]);
    expect(
      (await ctx.list.execute({ orgId: ctx.orgId, query: { includeArchived: 'true' } })).map(
        (item) => item.id,
      ),
    ).toEqual([created.id]);
    expect(
      (await ctx.list.execute({ orgId: ctx.orgId, query: { status: 'archived' } })).map(
        (item) => item.id,
      ),
    ).toEqual([created.id]);

    const restored = await ctx.setArchive.execute({
      orgId: ctx.orgId,
      workflowId: created.id,
      principal: ctx.principal,
      archived: false,
    });
    expect(restored.status).toBe('active');
    expect(restored.archivedAt).toBeNull();
    const restoredRow = await session.kysely
      .selectFrom('workflow_definitions')
      .selectAll()
      .where('id', '=', created.id)
      .executeTakeFirstOrThrow();
    expect(restoredRow.archived_at).toBeNull();
  });
});
