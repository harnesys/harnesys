import { describe, expect, test } from 'bun:test';
import { principal, setup } from './workflow-definition.use-cases.helpers.ts';
import { minimalSpec, TEST_ORG_ID } from './workflow-test.fixtures.ts';

describe('workflow definition archive use-case', () => {
  test('setArchive sets and clears archivedAt, audits events and filters archived', async () => {
    const ctx = setup();
    const created = await ctx.create.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { name: 'Audit', spec: minimalSpec() },
    });
    const archived = await ctx.setArchive.execute({
      orgId: TEST_ORG_ID,
      workflowId: created.id,
      principal,
      archived: true,
    });
    expect(archived.status).toBe('archived');
    expect(archived.archivedAt).not.toBeNull();
    expect(await ctx.list.execute({ orgId: TEST_ORG_ID, query: {} })).toEqual([]);
    expect(
      (await ctx.list.execute({ orgId: TEST_ORG_ID, query: { includeArchived: 'true' } })).map(
        (item) => item.id,
      ),
    ).toEqual([created.id]);
    expect(
      (await ctx.list.execute({ orgId: TEST_ORG_ID, query: { status: 'archived' } })).map(
        (item) => item.id,
      ),
    ).toEqual([created.id]);
    expect(ctx.audit.rows.at(-1)?.action).toBe('workflow_archived');
    expect(ctx.events.events.at(-1)).toMatchObject({
      type: 'definition',
      action: 'archived',
      orgId: TEST_ORG_ID,
      workflowId: created.id,
      definition: archived,
    });

    const eventsAfterArchive = ctx.events.events.length;
    const idempotent = await ctx.setArchive.execute({
      orgId: TEST_ORG_ID,
      workflowId: created.id,
      principal,
      archived: true,
    });
    expect(idempotent.archivedAt).toBe(archived.archivedAt);
    expect(ctx.events.events).toHaveLength(eventsAfterArchive);

    const restored = await ctx.setArchive.execute({
      orgId: TEST_ORG_ID,
      workflowId: created.id,
      principal,
      archived: false,
    });
    expect(restored.status).toBe('draft');
    expect(restored.archivedAt).toBeNull();
    expect(ctx.audit.rows.at(-1)?.action).toBe('workflow_restored');
    expect(ctx.events.events.at(-1)).toMatchObject({
      type: 'definition',
      action: 'restored',
      workflowId: created.id,
      definition: restored,
    });
    expect(
      (await ctx.list.execute({ orgId: TEST_ORG_ID, query: {} })).map((item) => item.id),
    ).toEqual([created.id]);

    await ctx.publish.execute({
      orgId: TEST_ORG_ID,
      workflowId: created.id,
      principal,
      body: {},
    });
    await ctx.setArchive.execute({
      orgId: TEST_ORG_ID,
      workflowId: created.id,
      principal,
      archived: true,
    });
    const restoredActive = await ctx.setArchive.execute({
      orgId: TEST_ORG_ID,
      workflowId: created.id,
      principal,
      archived: false,
    });
    expect(restoredActive.status).toBe('active');
    expect(restoredActive.archivedAt).toBeNull();
  });
});
