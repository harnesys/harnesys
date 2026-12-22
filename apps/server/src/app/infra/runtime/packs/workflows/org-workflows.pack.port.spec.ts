import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { WorkflowExportDocument, WorkflowSpec } from '@harnesys/contracts';
import { WorkflowPackError } from 'harnesys';
import { memoryThread } from '../../../../application/threads/thread.fakes.ts';
import { minimalSpec } from '../../../../application/workflows/definitions/workflow-test.fixtures.ts';
import { agentState } from '../../../../application/workflows/runs/workflow-runtime.fakes.ts';
import { agentSpec } from '../../../workflows/definitions/workflow-sql.test-fixtures.ts';
import {
  AGENT_ID,
  createPublished,
  ORG_ID,
  SCOPE,
  setup,
  startRun,
  type TestContext,
} from './org-workflows.pack.port.fixtures.ts';

let ctx: TestContext;

beforeEach(() => {
  ctx = setup();
});

afterEach(() => {
  ctx.close();
});

describe('OrgWorkflowsPackPort definitions and templates', () => {
  test('list/get/create/update/publish/getVersion/export flow works through use-cases', async () => {
    const created = await ctx.port.createWorkflow(SCOPE, {
      name: 'Audit Files',
      slug: 'audit-files',
      tags: ['audit'],
      spec: agentSpec(),
    });
    expect(created.definition.slug).toBe('audit-files');
    expect(created.definition.status).toBe('draft');
    expect(created.definition.createdBy?.id).toBe('actor-user-1');

    const listed = await ctx.port.listWorkflows(SCOPE, { query: 'audit' });
    expect(listed.items.map((item) => item.id)).toEqual([created.definition.id]);

    const fetched = await ctx.port.getWorkflow(SCOPE, created.definition.id);
    expect(fetched.definition.id).toBe(created.definition.id);

    const updated = await ctx.port.updateWorkflow(SCOPE, created.definition.id, {
      spec: minimalSpec('Audit v2'),
      tags: ['updated'],
    });
    expect(updated.definition.tags).toEqual(['updated']);
    expect(updated.definition.draft?.spec.meta.name).toBe('Audit v2');

    const published = await ctx.port.publishWorkflow(SCOPE, created.definition.id, {
      changeNote: 'release',
    });
    expect(published.definition.status).toBe('active');
    expect(published.version.status).toBe('published');

    const version = await ctx.port.getWorkflowVersion(
      SCOPE,
      created.definition.id,
      published.version.id,
    );
    expect(version.version.id).toBe(published.version.id);

    const exported = await ctx.port.exportWorkflow(SCOPE, created.definition.id);
    expect(exported.format).toBe('harnesys.workflow');
    expect(exported.versions).toHaveLength(1);

    await ctx.port.updateWorkflow(SCOPE, created.definition.id, { spec: minimalSpec('Audit v3') });
    const allVersions = await ctx.port.exportWorkflow(SCOPE, created.definition.id);
    expect(allVersions.versions.map((entry) => entry.status)).toEqual(['published', 'draft']);
    const pinned = await ctx.port.exportWorkflow(
      SCOPE,
      created.definition.id,
      published.version.id,
    );
    expect(pinned.versions.map((entry) => entry.id)).toEqual([published.version.id]);
  });

  test('archive hides from default list, blocks update/publish/run and restores by version state', async () => {
    const published = await createPublished(ctx);
    const archived = await ctx.port.setWorkflowArchived(SCOPE, published.workflowId, true);
    expect(archived.definition.status).toBe('archived');
    expect(archived.definition.archivedAt).not.toBeNull();
    expect(ctx.events.events.at(-1)).toMatchObject({
      type: 'definition',
      action: 'archived',
      orgId: ORG_ID,
      workflowId: published.workflowId,
    });
    expect((await ctx.port.listWorkflows(SCOPE, {})).items).toHaveLength(0);
    expect((await ctx.port.listWorkflows(SCOPE, { status: 'archived' })).items).toHaveLength(1);
    await expect(
      ctx.port.updateWorkflow(SCOPE, archived.definition.id, { name: 'Nope' }),
    ).rejects.toMatchObject({
      code: 'workflow_archived',
    });
    await expect(ctx.port.publishWorkflow(SCOPE, archived.definition.id, {})).rejects.toMatchObject(
      {
        code: 'workflow_archived',
      },
    );
    await expect(
      ctx.port.startRun(SCOPE, { workflowId: archived.definition.id, inputs: {} }),
    ).rejects.toMatchObject({ code: 'workflow_archived' });

    const restored = await ctx.port.setWorkflowArchived(SCOPE, archived.definition.id, false);
    expect(restored.definition.status).toBe('active');
    expect(restored.definition.archivedAt).toBeNull();
    expect(ctx.events.events.at(-1)).toMatchObject({
      action: 'restored',
      workflowId: archived.definition.id,
    });

    const draftOnly = await ctx.port.createWorkflow(SCOPE, {
      name: 'Draft only',
      slug: 'draft-only',
      spec: minimalSpec('Draft only'),
    });
    const archivedDraft = await ctx.port.setWorkflowArchived(SCOPE, draftOnly.definition.id, true);
    expect(archivedDraft.definition.status).toBe('archived');
    const restoredDraft = await ctx.port.setWorkflowArchived(SCOPE, draftOnly.definition.id, false);
    expect(restoredDraft.definition.status).toBe('draft');

    const eventsBeforeIdempotent = ctx.events.events.length;
    const idempotent = await ctx.port.setWorkflowArchived(SCOPE, draftOnly.definition.id, false);
    expect(idempotent.definition.status).toBe('draft');
    expect(ctx.audit.rows.filter((row) => row.action === 'workflow_archived').length).toBe(2);
    expect(ctx.events.events).toHaveLength(eventsBeforeIdempotent);
  });

  test('archive cascades to runs, cancels active runs and archives workflow threads', async () => {
    const published = await createPublished(ctx);
    ctx.runtime.agents.add(ORG_ID, AGENT_ID, 'Worker');
    ctx.runtime.agentSteps.onStart = (request) =>
      agentState('queued', {
        threadId: `thread-${request.workflowRunId}-1`,
        runId: `child-${request.workflowRunId}-1`,
      });
    const started = await startRun(ctx, {
      workflowId: published.workflowId,
      versionId: published.versionId,
      spec: published.spec,
    });
    await ctx.runtime.tick();
    expect((await ctx.runtime.runs.find(ORG_ID, started.runId))?.status).toBe('running');
    const threadId = 'thread-workflow-cascade';
    ctx.runtime.threadRecords.set(
      threadId,
      memoryThread({
        id: threadId,
        orgId: ORG_ID,
        kind: 'workflow',
        metadata: { workflow: { runId: started.runId } },
      }),
    );

    const archived = await ctx.port.setWorkflowArchived(SCOPE, published.workflowId, true);
    expect(archived.definition.archivedAt).not.toBeNull();
    const archivedRun = await ctx.runtime.runs.find(ORG_ID, started.runId);
    expect(archivedRun?.status).toBe('cancelled');
    expect(archivedRun?.outcome).toBe('cancelled');
    expect(archivedRun?.archivedAt).not.toBeNull();
    expect(ctx.runtime.threadRecords.get(threadId)?.archivedAt).not.toBeNull();
    expect(
      (
        await ctx.runtime.listRuns.execute({
          orgId: ORG_ID,
          query: { limit: 50 },
        })
      ).items.map((item) => item.id),
    ).not.toContain(started.runId);
    expect(
      (
        await ctx.runtime.listRuns.execute({
          orgId: ORG_ID,
          query: { limit: 50, includeArchived: 'true' },
        })
      ).items.map((item) => item.id),
    ).toContain(started.runId);

    const restored = await ctx.port.setWorkflowArchived(SCOPE, published.workflowId, false);
    expect(restored.definition.archivedAt).toBeNull();
    const restoredRun = await ctx.runtime.runs.find(ORG_ID, started.runId);
    expect(restoredRun?.status).toBe('cancelled');
    expect(restoredRun?.archivedAt).toBeNull();
    expect(ctx.runtime.threadRecords.get(threadId)?.archivedAt).toBeNull();
  });

  test('templates list and instantiate work, with template errors mapped', async () => {
    const listed = await ctx.port.listTemplates(SCOPE, { query: 'audit' });
    expect(listed.items.map((item) => item.id)).toContain('bundled:audit');

    const instantiated = await ctx.port.instantiateTemplate(SCOPE, 'bundled:audit', {
      name: 'From template',
    });
    expect(instantiated.definition.status).toBe('draft');
    expect(instantiated.definition.name).toBe('From template');
    expect(instantiated.definition.draft?.spec.meta.name).toBe('Bundled Audit');

    const orgTemplate = await ctx.orgTemplates.createTemplate(ORG_ID, {
      id: crypto.randomUUID(),
      name: 'Org template',
      description: 'org',
      tags: ['org'],
      spec: minimalSpec('Org'),
      createdBy: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    const fromOrg = await ctx.port.instantiateTemplate(SCOPE, orgTemplate.id, {
      slug: 'org-flow',
    });
    expect(fromOrg.definition.slug).toBe('org-flow');

    await expect(ctx.port.instantiateTemplate(SCOPE, 'bundled:missing', {})).rejects.toMatchObject({
      code: 'workflow_template_not_found',
    });
    await expect(
      ctx.port.instantiateTemplate(SCOPE, 'bundled:audit', { slug: 'org-flow' }),
    ).rejects.toMatchObject({ code: 'workflow_slug_taken' });
  });

  test('import maps agents and reports validation/import errors', async () => {
    const source = await createPublished(ctx, 'Imported source', 'import-source', agentSpec());
    const document = await ctx.port.exportWorkflow(SCOPE, source.workflowId);
    const mappedAgent = '22222222-2222-4222-8222-222222222222';
    const imported = await ctx.port.importWorkflow(SCOPE, {
      document,
      slug: 'imported-copy',
      agentMapping: { [AGENT_ID]: mappedAgent },
    });
    expect(imported.definition.slug).toBe('imported-copy');
    expect(imported.definition.activeVersion?.capabilities.agents).toEqual([
      { agentId: mappedAgent, nodeIds: ['ask'] },
    ]);

    await expect(
      ctx.port.importWorkflow(SCOPE, { document, slug: 'imported-copy' }),
    ).rejects.toMatchObject({ code: 'workflow_slug_taken' });

    const brokenDocument: WorkflowExportDocument = {
      ...document,
      versions: [],
    };
    const invalid = await ctx.port
      .importWorkflow(SCOPE, { document: brokenDocument })
      .catch((error: unknown) => error);
    expect(invalid).toBeInstanceOf(WorkflowPackError);
    expect((invalid as WorkflowPackError).code).toBe('workflow_import_invalid');
    const issues = (
      (invalid as WorkflowPackError).details as { issues?: Array<{ action?: string }> }
    ).issues;
    expect(issues?.length).toBeGreaterThan(0);
    expect(issues?.every((issue) => typeof issue.action === 'string')).toBe(true);
  });

  test('definition errors are mapped to actionable pack errors', async () => {
    const missingId = crypto.randomUUID();
    await expect(ctx.port.getWorkflow(SCOPE, missingId)).rejects.toMatchObject({
      code: 'workflow_not_found',
    });
    const created = await ctx.port.createWorkflow(SCOPE, {
      name: 'Audit',
      slug: 'audit',
      spec: minimalSpec(),
    });
    await expect(
      ctx.port.getWorkflowVersion(SCOPE, created.definition.id, crypto.randomUUID()),
    ).rejects.toMatchObject({ code: 'workflow_version_not_found' });
    await expect(
      ctx.port.createWorkflow(SCOPE, { name: 'Other', slug: 'audit', spec: minimalSpec() }),
    ).rejects.toMatchObject({ code: 'workflow_slug_taken' });
    const invalidSpec: WorkflowSpec = {
      ...minimalSpec('bad'),
      graph: { nodes: [], edges: [] },
    };
    await expect(
      ctx.port.publishWorkflow(SCOPE, created.definition.id, { spec: invalidSpec }),
    ).rejects.toMatchObject({ code: 'workflow_validation_failed' });
  });
});

describe('WorkflowDefinitionReaderAdapter', () => {
  test('resolves published versions, drafts, archives and definitions', async () => {
    const published = await createPublished(ctx, 'Audit', 'audit', agentSpec());
    const active = await ctx.reader.resolvePublishedVersion(ORG_ID, published.workflowId);
    expect(active?.versionId).toBe(published.versionId);
    expect(active?.spec).toEqual(published.spec);
    expect(
      await ctx.reader.resolveVersion(ORG_ID, published.workflowId, published.versionId),
    ).toBeDefined();

    const draftOnly = await ctx.port.createWorkflow(SCOPE, {
      name: 'Draft only',
      slug: 'draft-only',
      spec: minimalSpec('Draft'),
    });
    expect(
      await ctx.reader.resolvePublishedVersion(ORG_ID, draftOnly.definition.id),
    ).toBeUndefined();
    const draftVersionId = draftOnly.definition.draftVersionId;
    expect(draftVersionId).toBeDefined();
    if (draftVersionId !== undefined && draftVersionId !== null) {
      expect(
        await ctx.reader.resolveVersion(ORG_ID, draftOnly.definition.id, draftVersionId),
      ).toBeDefined();
      expect(
        await ctx.reader.resolvePublishedVersion(ORG_ID, draftOnly.definition.id, draftVersionId),
      ).toBeUndefined();
    }

    const found = await ctx.reader.findDefinition(ORG_ID, published.workflowId);
    expect(found).toMatchObject({
      id: published.workflowId,
      name: 'Audit',
      activeVersionId: published.versionId,
      status: 'active',
    });

    await ctx.port.setWorkflowArchived(SCOPE, published.workflowId, true);
    expect(await ctx.reader.resolvePublishedVersion(ORG_ID, published.workflowId)).toBeUndefined();
    expect(
      await ctx.reader.resolveVersion(ORG_ID, published.workflowId, published.versionId),
    ).toBeDefined();
    expect((await ctx.reader.findDefinition(ORG_ID, published.workflowId))?.status).toBe(
      'archived',
    );
  });
});
