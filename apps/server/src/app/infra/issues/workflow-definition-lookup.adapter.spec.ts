import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { BoardTransferWorkflowSnapshot } from '@harnesys/contracts';
import { CreateWorkflowUseCase } from '../../application/workflows/definitions/create-workflow.use-case.ts';
import { UpdateWorkflowUseCase } from '../../application/workflows/definitions/update-workflow.use-case.ts';
import { RecordingWorkflowDefinitionEvents } from '../../application/workflows/definitions/workflow-test.fixtures.ts';
import { PublishWorkflowUseCase } from '../../application/workflows/versions/publish-workflow.use-case.ts';
import {
  createSqliteWorkflowStore,
  minimalSpec,
  type SqliteWorkflowStore,
  testPrincipal,
} from '../workflows/definitions/workflow-sql.test-fixtures.ts';
import { WorkflowBoardTransferImportAdapter } from './workflow-board-transfer-import.adapter.ts';
import { WorkflowDefinitionLookupAdapter } from './workflow-definition-lookup.adapter.ts';

let store: SqliteWorkflowStore;

beforeEach(() => {
  store = createSqliteWorkflowStore();
});

afterEach(() => {
  store.close();
});

function useCases() {
  const principal = testPrincipal(store.orgId);
  return {
    orgId: store.orgId,
    principal,
    create: new CreateWorkflowUseCase(
      store.definitions,
      store.validator,
      store.actors,
      store.audit,
    ),
    update: new UpdateWorkflowUseCase(store.definitions, store.validator, store.audit),
    publish: new PublishWorkflowUseCase(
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
): Promise<{ workflowId: string; versionId: string }> {
  const created = await ctx.create.execute({
    orgId: ctx.orgId,
    principal: ctx.principal,
    body: { name, slug, spec: minimalSpec(name) },
  });
  const versionId = created.draft?.id ?? '';
  const published = await ctx.publish.execute({
    orgId: ctx.orgId,
    workflowId: created.id,
    principal: ctx.principal,
    body: {},
  });
  return { workflowId: created.id, versionId: published.version.id || versionId };
}

describe('WorkflowDefinitionLookupAdapter on SQLite', () => {
  test('resolves the active published version, pinned versions and unpublishable drafts', async () => {
    const ctx = useCases();
    const first = await createPublished(ctx, 'Audit', 'audit');
    const lookup = new WorkflowDefinitionLookupAdapter(store.definitions);

    const active = await lookup.resolvePublished({
      orgId: ctx.orgId,
      workflowId: first.workflowId,
    });
    expect(active).toMatchObject({
      workflowId: first.workflowId,
      versionId: first.versionId,
      versionNumber: 1,
      slug: 'audit',
      name: 'Audit',
    });
    expect(active?.spec.graph.nodes).toHaveLength(2);
    expect(active?.outputSchema).toEqual({});
    expect(active?.capabilities).toBeDefined();
    expect(await lookup.workflowExists(ctx.orgId, first.workflowId)).toBe(true);
    expect(await lookup.workflowExists(ctx.orgId, 'missing')).toBe(false);

    // Draft v2 is not published and cannot be resolved as published or active.
    const updated = await ctx.update.execute({
      orgId: ctx.orgId,
      workflowId: first.workflowId,
      principal: ctx.principal,
      body: { spec: minimalSpec('Audit v2') },
    });
    const draftId = updated.draft?.id ?? '';
    expect(
      await lookup.resolvePublished({
        orgId: ctx.orgId,
        workflowId: first.workflowId,
        versionNumber: 2,
      }),
    ).toBeUndefined();
    expect(
      await lookup.resolvePublishedVersion({
        orgId: ctx.orgId,
        workflowId: first.workflowId,
        versionId: draftId,
      }),
    ).toBeUndefined();
    expect(
      await lookup.resolvePublished({ orgId: ctx.orgId, workflowId: first.workflowId }),
    ).toMatchObject({ versionNumber: 1, versionId: first.versionId });

    const v2 = await ctx.publish.execute({
      orgId: ctx.orgId,
      workflowId: first.workflowId,
      principal: ctx.principal,
      body: {},
    });
    await expect(
      lookup.resolvePublished({
        orgId: ctx.orgId,
        workflowId: first.workflowId,
        versionNumber: 1,
      }),
    ).resolves.toMatchObject({ versionId: first.versionId, versionNumber: 1 });
    await expect(
      lookup.resolvePublished({ orgId: ctx.orgId, workflowId: first.workflowId }),
    ).resolves.toMatchObject({ versionId: v2.version.id, versionNumber: 2 });
    await expect(
      lookup.resolvePublishedVersion({
        orgId: ctx.orgId,
        workflowId: first.workflowId,
        versionId: first.versionId,
      }),
    ).resolves.toMatchObject({ versionNumber: 1 });
    expect(
      await lookup.resolvePublished({ orgId: ctx.orgId, workflowId: 'missing' }),
    ).toBeUndefined();
  });
});

describe('WorkflowBoardTransferImportAdapter on SQLite', () => {
  test('imports a published snapshot, is idempotent on content and resolves through lookup', async () => {
    const ctx = useCases();
    const source = await createPublished(ctx, 'Audit', 'audit');
    const sourceDefinition = await store.definitions.getDefinition(ctx.orgId, source.workflowId);
    const sourceVersion = await store.definitions.getVersion(
      ctx.orgId,
      source.workflowId,
      source.versionId,
    );
    if (!sourceDefinition || !sourceVersion) {
      throw new Error('expected source workflow');
    }
    const snapshot: BoardTransferWorkflowSnapshot = {
      id: sourceDefinition.id,
      slug: sourceDefinition.slug,
      name: sourceDefinition.name,
      description: 'Imported audit',
      tags: ['qa'],
      versionId: sourceVersion.id,
      versionNumber: sourceVersion.versionNumber,
      spec: sourceVersion.spec,
      capabilities: sourceVersion.capabilities,
      contentHash: sourceVersion.contentHash,
      publishedAt: sourceVersion.publishedAt ?? sourceVersion.createdAt,
    };
    const events = new RecordingWorkflowDefinitionEvents();
    const importer = new WorkflowBoardTransferImportAdapter(
      store.definitions,
      store.validator,
      store.actors,
      events,
    );
    const imported = await importer.importSnapshot({
      orgId: ctx.orgId,
      snapshot,
      name: 'Imported audit',
      slug: 'imported-audit',
      actorUserId: 'user-1',
    });
    expect(imported.versionNumber).toBe(1);
    expect(events.events).toHaveLength(1);
    expect(events.events[0]).toMatchObject({
      type: 'definition',
      action: 'imported',
      orgId: ctx.orgId,
      workflowId: imported.workflowId,
      versionId: imported.versionId,
      at: expect.any(String),
    });
    expect(events.events[0]?.type === 'definition' ? events.events[0].definition?.id : null).toBe(
      imported.workflowId,
    );
    const definition = await store.definitions.getDefinition(ctx.orgId, imported.workflowId);
    expect(definition).toMatchObject({
      slug: 'imported-audit',
      name: 'Imported audit',
      description: 'Imported audit',
      tags: ['qa'],
      status: 'active',
      activeVersionId: imported.versionId,
    });
    expect(definition?.createdBy?.id).toBe('actor-user-1');
    const lookup = new WorkflowDefinitionLookupAdapter(store.definitions);
    await expect(
      lookup.resolvePublished({ orgId: ctx.orgId, workflowId: imported.workflowId }),
    ).resolves.toMatchObject({
      versionId: imported.versionId,
      versionNumber: 1,
      name: 'Imported audit',
    });

    const again = await importer.importSnapshot({
      orgId: ctx.orgId,
      snapshot,
      name: 'Imported audit',
      slug: 'imported-audit',
    });
    expect(again).toEqual(imported);
    expect(events.events).toHaveLength(1);

    const changed = await importer.importSnapshot({
      orgId: ctx.orgId,
      snapshot: { ...snapshot, spec: minimalSpec('Changed'), name: 'Changed' },
      name: 'Changed',
      slug: 'imported-audit',
    });
    expect(changed.workflowId).not.toBe(imported.workflowId);
    expect(changed.versionNumber).toBe(1);
    expect(events.events).toHaveLength(2);
    expect(events.events.at(-1)).toMatchObject({
      action: 'imported',
      workflowId: changed.workflowId,
      versionId: changed.versionId,
    });
    const changedDefinition = await store.definitions.getDefinition(ctx.orgId, changed.workflowId);
    expect(changedDefinition?.slug).toBe('imported-audit-2');
  });
});
