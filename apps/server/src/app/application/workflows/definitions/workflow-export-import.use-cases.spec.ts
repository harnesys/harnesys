import { describe, expect, test } from 'bun:test';
import type { WorkflowExportDocument } from '@harnesys/contracts';
import type { UserPrincipal } from '../../../domain/identity/principal.ts';
import {
  WorkflowConflict,
  WorkflowNotFound,
  WorkflowValidation,
} from '../../../domain/workflow/definition/workflow-definition.error.ts';
import { PublishWorkflowUseCase } from '../versions/publish-workflow.use-case.ts';
import { CreateWorkflowUseCase } from './create-workflow.use-case.ts';
import { ExportWorkflowUseCase } from './export-workflow.use-case.ts';
import { ImportWorkflowUseCase } from './import-workflow.use-case.ts';
import { InMemoryWorkflowDefinitionRepository } from './in-memory-workflow-definition.repository.ts';
import { UpdateWorkflowUseCase } from './update-workflow.use-case.ts';
import {
  agentSpec,
  ContractsWorkflowSpecValidator,
  minimalSpec,
  RecordingOrgAudit,
  RecordingWorkflowDefinitionEvents,
  StubWorkflowActors,
  subflowSpec,
  TEST_AGENT_ID,
  TEST_AGENT_ID_2,
  TEST_ORG_ID,
  TEST_USER_ID,
} from './workflow-test.fixtures.ts';

const principal: UserPrincipal = {
  kind: 'user',
  userId: TEST_USER_ID,
  orgId: TEST_ORG_ID,
  capabilities: ['desk.read', 'desk.write'],
  isHostAdmin: false,
};

function setup() {
  const repository = new InMemoryWorkflowDefinitionRepository();
  const validator = new ContractsWorkflowSpecValidator();
  const actors = new StubWorkflowActors();
  const audit = new RecordingOrgAudit();
  const events = new RecordingWorkflowDefinitionEvents();
  return {
    repository,
    validator,
    actors,
    audit,
    events,
    create: new CreateWorkflowUseCase(repository, validator, actors, audit, events),
    update: new UpdateWorkflowUseCase(repository, validator, audit, events),
    publish: new PublishWorkflowUseCase(repository, validator, actors, audit, events),
    exporter: new ExportWorkflowUseCase(repository),
    importer: new ImportWorkflowUseCase(repository, validator, actors, audit, events),
  };
}

async function createPublished(
  ctx: ReturnType<typeof setup>,
  name: string,
  slug: string,
  spec = minimalSpec(name),
) {
  const created = await ctx.create.execute({
    orgId: TEST_ORG_ID,
    principal,
    body: { name, slug, spec },
  });
  await ctx.publish.execute({
    orgId: TEST_ORG_ID,
    workflowId: created.id,
    principal,
    body: {},
  });
  return created.id;
}

describe('workflow export/import use-cases', () => {
  test('export includes versions and resolved dependencies', async () => {
    const ctx = setup();
    const targetId = await createPublished(ctx, 'Target', 'target');
    const parentId = await createPublished(ctx, 'Parent', 'parent', subflowSpec(targetId));
    await ctx.update.execute({
      orgId: TEST_ORG_ID,
      workflowId: parentId,
      principal,
      body: { description: 'changed' },
    });
    const document = await ctx.exporter.execute({
      orgId: TEST_ORG_ID,
      workflowId: parentId,
    });
    expect(document.format).toBe('harnesys.workflow');
    expect(document.version).toBe(1);
    expect(document.definition.id).toBe(parentId);
    expect(document.versions.map((version) => version.versionNumber)).toEqual([1]);
    expect(document.dependencies).toEqual([
      { workflowId: targetId, slug: 'target', name: 'Target' },
    ]);
    await expect(
      ctx.exporter.execute({ orgId: TEST_ORG_ID, workflowId: crypto.randomUUID() }),
    ).rejects.toThrow(WorkflowNotFound);
  });

  test('export orders multiple versions ascending including drafts', async () => {
    const ctx = setup();
    const workflowId = await createPublished(ctx, 'Audit', 'audit');
    await ctx.update.execute({
      orgId: TEST_ORG_ID,
      workflowId,
      principal,
      body: { spec: agentSpec() },
    });
    const document = await ctx.exporter.execute({ orgId: TEST_ORG_ID, workflowId });
    expect(document.versions.map((version) => version.versionNumber)).toEqual([1, 2]);
    expect(document.versions.map((version) => version.status)).toEqual(['published', 'draft']);
  });

  test('import remaps agents, regenerates ids and preserves published state', async () => {
    const ctx = setup();
    const sourceId = await createPublished(
      ctx,
      'Agent flow',
      'agent-flow',
      agentSpec(TEST_AGENT_ID),
    );
    const document = await ctx.exporter.execute({ orgId: TEST_ORG_ID, workflowId: sourceId });
    const eventsBeforeImport = ctx.events.events.length;
    const { definition: imported, idMapping } = await ctx.importer.execute({
      orgId: TEST_ORG_ID,
      principal,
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
    expect(imported.activeVersion?.spec.meta.name).toBe('Agent flow');
    expect(imported.activeVersion?.spec).not.toEqual(document.versions[0]?.spec);
    expect(idMapping).toEqual({
      definitionId: { from: document.definition.id, to: imported.id },
      versionIds: { [document.versions[0]?.id ?? '']: imported.activeVersionId ?? '' },
    });
    expect(imported.activeVersion?.capabilities.agents).toEqual([
      { agentId: TEST_AGENT_ID_2, nodeIds: ['ask'] },
    ]);
    expect(imported.activeVersion?.contentHash).not.toBe(document.versions[0]?.contentHash);
    expect(imported.createdBy?.id).toBe(`actor-${TEST_USER_ID}`);
    expect(ctx.audit.rows.at(-1)?.action).toBe('workflow_imported');
    expect(ctx.events.events.slice(eventsBeforeImport)).toEqual([
      {
        type: 'definition',
        action: 'imported',
        orgId: TEST_ORG_ID,
        workflowId: imported.id,
        definition: imported,
        versions: await ctx.repository.listVersions(TEST_ORG_ID, imported.id),
        versionId: imported.activeVersionId ?? undefined,
        at: expect.any(String),
      },
    ]);
  });

  test('import conflicts on slug unless overwrite replaces existing definition', async () => {
    const ctx = setup();
    const sourceId = await createPublished(ctx, 'Audit', 'audit');
    const document = await ctx.exporter.execute({ orgId: TEST_ORG_ID, workflowId: sourceId });
    const { definition: first } = await ctx.importer.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { document, slug: 'copy' },
    });
    const eventsBeforeConflict = ctx.events.events.length;
    await expect(
      ctx.importer.execute({
        orgId: TEST_ORG_ID,
        principal,
        body: { document, slug: 'copy' },
      }),
    ).rejects.toThrow(WorkflowConflict);
    expect(ctx.events.events).toHaveLength(eventsBeforeConflict);
    const { definition: replaced } = await ctx.importer.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { document, slug: 'copy', name: 'Replaced', overwrite: true },
    });
    expect(replaced.id).toBe(first.id);
    expect(replaced.name).toBe('Replaced');
    expect(replaced.activeVersion?.spec.meta.name).toBe('Replaced');
    expect(replaced.versionCount).toBe(first.versionCount);
    expect(ctx.events.events.at(-1)).toMatchObject({
      action: 'imported',
      workflowId: first.id,
    });
  });

  test('import keeps draft-only workflows as draft and validates mappings', async () => {
    const ctx = setup();
    const created = await ctx.create.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { name: 'Draft flow', slug: 'draft-flow', spec: agentSpec() },
    });
    const document = await ctx.exporter.execute({ orgId: TEST_ORG_ID, workflowId: created.id });
    const { definition: importedDraft } = await ctx.importer.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { document, slug: 'draft-copy' },
    });
    expect(importedDraft.status).toBe('draft');
    expect(importedDraft.activeVersionId).toBeNull();
    expect(importedDraft.draft?.status).toBe('draft');
    await expect(
      ctx.importer.execute({
        orgId: TEST_ORG_ID,
        principal,
        body: {
          document,
          slug: 'bad-mapping',
          agentMapping: { [TEST_AGENT_ID]: 'not-a-uuid' },
        },
      }),
    ).rejects.toThrow(WorkflowValidation);
  });

  test('import derives slug from a new name, syncs spec.meta.name and returns id mapping', async () => {
    const ctx = setup();
    const sourceId = await createPublished(ctx, 'Audit', 'audit');
    const document = await ctx.exporter.execute({ orgId: TEST_ORG_ID, workflowId: sourceId });
    const { definition: imported, idMapping } = await ctx.importer.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { document, name: 'Renamed Flow' },
    });
    expect(imported.slug).toBe('renamed-flow');
    expect(imported.name).toBe('Renamed Flow');
    expect(imported.activeVersion?.spec.meta.name).toBe('Renamed Flow');
    expect(idMapping.definitionId).toEqual({ from: sourceId, to: imported.id });
    const versionId = document.versions[0]?.id ?? '';
    expect(idMapping.versionIds[versionId]).toBe(imported.activeVersionId ?? '');
  });

  test('import rejects malformed version-definition linkage', async () => {
    const ctx = setup();
    const sourceId = await createPublished(ctx, 'Audit', 'audit');
    const document = await ctx.exporter.execute({ orgId: TEST_ORG_ID, workflowId: sourceId });
    const broken = structuredClone(document) as WorkflowExportDocument;
    const first = broken.versions[0];
    if (first !== undefined) {
      first.definitionId = crypto.randomUUID();
    }
    await expect(
      ctx.importer.execute({
        orgId: TEST_ORG_ID,
        principal,
        body: { document: broken, slug: 'broken' },
      }),
    ).rejects.toThrow(WorkflowValidation);
  });
});
