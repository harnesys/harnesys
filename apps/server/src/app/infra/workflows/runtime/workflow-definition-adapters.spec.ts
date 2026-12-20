import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  WorkflowNotFound,
  WorkflowValidation,
} from '../../../domain/workflow/definition/workflow-definition.error.ts';
import {
  createSqliteWorkflowRuntimeStore,
  runtimeTestSpec,
  type SqliteWorkflowRuntimeStore,
  seedPublishedWorkflow,
} from './sql/workflow-runtime.sql.test-fixtures.ts';
import { WorkflowDefinitionReaderAdapter } from './workflow-definition-reader.adapter.ts';
import { WorkflowVersionWriterAdapter } from './workflow-version-writer.adapter.ts';

let store: SqliteWorkflowRuntimeStore;
let reader: WorkflowDefinitionReaderAdapter;
let writer: WorkflowVersionWriterAdapter;

beforeEach(() => {
  store = createSqliteWorkflowRuntimeStore();
  reader = new WorkflowDefinitionReaderAdapter(store.definitions);
  writer = new WorkflowVersionWriterAdapter(store.definitions, store.validator);
});

afterEach(() => {
  store.close();
});

describe('SR-DEF runtime adapters', () => {
  test('reader resolves active published version, explicit version and definition metadata', async () => {
    const { workflowId, versionId } = await seedPublishedWorkflow(
      store,
      store.orgId,
      'Reader Test',
    );
    const active = await reader.resolvePublishedVersion(store.orgId, workflowId);
    expect(active).toMatchObject({
      workflowId,
      versionId,
      versionNumber: 1,
      workflowName: 'Reader Test',
    });
    expect(active?.spec.meta.name).toBe('Reader Test');
    const explicit = await reader.resolvePublishedVersion(store.orgId, workflowId, versionId);
    expect(explicit?.versionId).toBe(versionId);
    const exact = await reader.resolveVersion(store.orgId, workflowId, versionId);
    expect(exact?.spec.meta.name).toBe('Reader Test');
    expect(exact?.spec.graph).toEqual(runtimeTestSpec('Reader Test').graph);
    expect(await reader.findDefinition(store.orgId, workflowId)).toEqual({
      id: workflowId,
      name: 'Reader Test',
      activeVersionId: versionId,
      status: 'active',
    });
    expect(
      await reader.resolvePublishedVersion(store.orgId, workflowId, crypto.randomUUID()),
    ).toBeUndefined();
    expect(await reader.resolvePublishedVersion(store.orgId, crypto.randomUUID())).toBeUndefined();
    expect(await reader.findDefinition(store.orgId, crypto.randomUUID())).toBeUndefined();
  });

  test('writer creates a next draft version, then updates the same draft in place', async () => {
    const { workflowId, versionId } = await seedPublishedWorkflow(
      store,
      store.orgId,
      'Writer Test',
    );
    const amended = runtimeTestSpec('Writer Test Amended');
    const created = await writer.saveDraftVersion({
      orgId: store.orgId,
      workflowId,
      spec: amended,
      sourceRunId: crypto.randomUUID(),
      amendmentId: crypto.randomUUID(),
      actor: store.actors.byId.get('actor-user-1') ?? null,
      changeNote: 'first amendment',
    });
    expect(created.versionNumber).toBe(2);
    const versionsAfterCreate = await store.definitions.listVersions(store.orgId, workflowId);
    expect(versionsAfterCreate.map((version) => [version.versionNumber, version.status])).toEqual([
      [2, 'draft'],
      [1, 'published'],
    ]);
    const draft = versionsAfterCreate.find((version) => version.id === created.versionId);
    expect(draft?.changeNote).toBe('first amendment');
    expect(draft?.spec.meta.name).toBe('Writer Test Amended');
    const stillPublished = await reader.resolvePublishedVersion(store.orgId, workflowId);
    expect(stillPublished?.versionId).toBe(versionId);
    expect(stillPublished?.spec.meta.name).toBe('Writer Test');

    const amendedAgain = runtimeTestSpec('Writer Test Amended Again');
    const updated = await writer.saveDraftVersion({
      orgId: store.orgId,
      workflowId,
      spec: amendedAgain,
      sourceRunId: crypto.randomUUID(),
      amendmentId: crypto.randomUUID(),
      actor: null,
    });
    expect(updated).toMatchObject({ versionId: created.versionId, versionNumber: 2 });
    expect(updated.version?.id).toBe(created.versionId);
    expect(updated.definition?.draft?.id).toBe(created.versionId);
    expect(updated.versions?.map((version) => version.id)).toContain(created.versionId);
    const versionsAfterUpdate = await store.definitions.listVersions(store.orgId, workflowId);
    expect(versionsAfterUpdate).toHaveLength(2);
    const draftAgain = versionsAfterUpdate.find((version) => version.id === created.versionId);
    expect(draftAgain?.spec.meta.name).toBe('Writer Test Amended Again');
    expect(draftAgain?.changeNote).toBe('first amendment');
  });

  test('writer rejects missing workflows and invalid specs', async () => {
    const { workflowId } = await seedPublishedWorkflow(store, store.orgId, 'Writer Error Test');
    await expect(
      writer.saveDraftVersion({
        orgId: store.orgId,
        workflowId: crypto.randomUUID(),
        spec: runtimeTestSpec(),
        sourceRunId: crypto.randomUUID(),
        amendmentId: crypto.randomUUID(),
        actor: null,
      }),
    ).rejects.toBeInstanceOf(WorkflowNotFound);
    await expect(
      writer.saveDraftVersion({
        orgId: store.orgId,
        workflowId,
        spec: {
          schemaVersion: 1,
          meta: { name: 'broken' },
          graph: { nodes: [], edges: [] },
        } as never,
        sourceRunId: crypto.randomUUID(),
        amendmentId: crypto.randomUUID(),
        actor: null,
      }),
    ).rejects.toBeInstanceOf(WorkflowValidation);
  });
});
