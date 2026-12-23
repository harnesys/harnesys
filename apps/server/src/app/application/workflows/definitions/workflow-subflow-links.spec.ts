import { describe, expect, test } from 'bun:test';
import type { WorkflowSpec } from '@harnesys/contracts';
import { WorkflowValidation } from '../../../domain/workflow/definition/workflow-definition.error.ts';
import { buildWorkflowVersionContent } from '../../../domain/workflow/definition/workflow-definition.ts';
import { ExportWorkflowUseCase } from './export-workflow.use-case.ts';
import { ImportWorkflowUseCase } from './import-workflow.use-case.ts';
import { principal, setup } from './workflow-definition.use-cases.helpers.ts';
import { minimalSpec, subflowSpec, TEST_ORG_ID } from './workflow-test.fixtures.ts';

async function seedPublished(
  ctx: ReturnType<typeof setup>,
  id: string,
  slug: string,
  spec: WorkflowSpec,
): Promise<void> {
  const versionId = crypto.randomUUID();
  const now = new Date().toISOString();
  await ctx.repository.importDefinition(TEST_ORG_ID, {
    definition: {
      id,
      slug,
      name: slug,
      description: '',
      tags: [],
      status: 'active',
      activeVersionId: versionId,
      createdBy: null,
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
    },
    versions: [
      {
        id: versionId,
        versionNumber: 1,
        status: 'published',
        ...buildWorkflowVersionContent(spec),
        publishedAt: now,
        publishedBy: null,
        createdAt: now,
      },
    ],
  });
}

describe('workflow subflow link validation', () => {
  test('rejects unknown, draft and missing-version subflow references', async () => {
    const ctx = setup();
    const missingId = crypto.randomUUID();
    const missing = await ctx.validate.execute({
      orgId: TEST_ORG_ID,
      spec: subflowSpec(missingId),
    });
    expect(missing.valid).toBe(false);
    const missingIssue = missing.issues.find((issue) => issue.code === 'unknown_subflow_workflow');
    expect(missingIssue).toMatchObject({ nodeId: 'call', severity: 'error' });
    expect(missingIssue?.action).toBeTruthy();
    await expect(
      ctx.create.execute({
        orgId: TEST_ORG_ID,
        principal,
        body: { name: 'Parent', spec: subflowSpec(missingId) },
      }),
    ).rejects.toThrow(WorkflowValidation);

    const child = await ctx.create.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { name: 'Child', spec: minimalSpec('Child') },
    });
    const draftChild = await ctx.validate.execute({
      orgId: TEST_ORG_ID,
      spec: subflowSpec(child.id),
    });
    expect(draftChild.valid).toBe(false);
    expect(draftChild.issues.some((issue) => issue.code === 'unknown_subflow_workflow')).toBe(true);
    await expect(
      ctx.create.execute({
        orgId: TEST_ORG_ID,
        principal,
        body: { name: 'Parent draft child', spec: subflowSpec(child.id) },
      }),
    ).rejects.toThrow(WorkflowValidation);

    await ctx.publish.execute({
      orgId: TEST_ORG_ID,
      workflowId: child.id,
      principal,
      body: {},
    });
    const valid = await ctx.validate.execute({
      orgId: TEST_ORG_ID,
      spec: subflowSpec(child.id),
    });
    expect(valid).toEqual({ valid: true, issues: [] });
    const missingVersion = await ctx.validate.execute({
      orgId: TEST_ORG_ID,
      spec: subflowSpec(child.id, crypto.randomUUID()),
    });
    expect(missingVersion.valid).toBe(false);
    expect(missingVersion.issues.some((issue) => issue.code === 'subflow_version_missing')).toBe(
      true,
    );

    const parent = await ctx.create.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { name: 'Parent', spec: subflowSpec(child.id) },
    });
    await ctx.publish.execute({
      orgId: TEST_ORG_ID,
      workflowId: parent.id,
      principal,
      body: {},
    });
    const selfReferenced = await ctx.update.execute({
      orgId: TEST_ORG_ID,
      workflowId: parent.id,
      principal,
      body: { spec: subflowSpec(parent.id) },
    });
    expect(selfReferenced.id).toBe(parent.id);
  });

  test('publish rejects an inline spec referencing an unpublished child', async () => {
    const ctx = setup();
    const child = await ctx.create.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { name: 'Child', spec: minimalSpec('Child') },
    });
    const parent = await ctx.create.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { name: 'Parent', spec: minimalSpec('Parent') },
    });
    await expect(
      ctx.publish.execute({
        orgId: TEST_ORG_ID,
        workflowId: parent.id,
        principal,
        body: { spec: subflowSpec(child.id) },
      }),
    ).rejects.toThrow(WorkflowValidation);
  });

  test('rejects mutual subflow cycles for validate and create', async () => {
    const ctx = setup();
    const idA = crypto.randomUUID();
    const idB = crypto.randomUUID();
    await seedPublished(ctx, idA, 'flow-a', subflowSpec(idB));
    await seedPublished(ctx, idB, 'flow-b', subflowSpec(idA));
    const validation = await ctx.validate.execute({
      orgId: TEST_ORG_ID,
      spec: subflowSpec(idA),
    });
    expect(validation.valid).toBe(false);
    const cycle = validation.issues.find((issue) => issue.code === 'subflow_cycle');
    expect(cycle).toMatchObject({
      nodeId: 'call',
      path: ['graph', 'nodes', 1, 'workflowId'],
      severity: 'error',
    });
    expect(cycle?.action).toBeTruthy();
    await expect(
      ctx.create.execute({
        orgId: TEST_ORG_ID,
        principal,
        body: { name: 'Cycle copy', spec: subflowSpec(idA) },
      }),
    ).rejects.toThrow(WorkflowValidation);
  });

  test('validate with workflowId catches candidate mutual cycles and allows direct self-reference', async () => {
    const ctx = setup();
    const idA = crypto.randomUUID();
    const idB = crypto.randomUUID();
    await seedPublished(ctx, idA, 'flow-a', minimalSpec('A'));
    await seedPublished(ctx, idB, 'flow-b', subflowSpec(idA));
    const candidateA = subflowSpec(idB);

    const withContext = await ctx.validate.execute({
      orgId: TEST_ORG_ID,
      spec: candidateA,
      workflowId: idA,
    });
    expect(withContext.valid).toBe(false);
    const cycle = withContext.issues.find((issue) => issue.code === 'subflow_cycle');
    expect(cycle).toMatchObject({
      nodeId: 'call',
      path: ['graph', 'nodes', 1, 'workflowId'],
      severity: 'error',
    });
    expect(cycle?.action).toBeTruthy();

    const withoutContext = await ctx.validate.execute({
      orgId: TEST_ORG_ID,
      spec: candidateA,
    });
    expect(withoutContext).toEqual({ valid: true, issues: [] });

    const selfReference = await ctx.validate.execute({
      orgId: TEST_ORG_ID,
      spec: subflowSpec(idA),
      workflowId: idA,
    });
    expect(selfReference).toEqual({ valid: true, issues: [] });
  });

  test('rejects subflow cycles on update, publish and import', async () => {
    const ctx = setup();
    const a = await ctx.create.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { name: 'A', spec: minimalSpec('A') },
    });
    await ctx.publish.execute({ orgId: TEST_ORG_ID, workflowId: a.id, principal, body: {} });
    const b = await ctx.create.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { name: 'B', spec: subflowSpec(a.id) },
    });
    await ctx.publish.execute({ orgId: TEST_ORG_ID, workflowId: b.id, principal, body: {} });
    await expect(
      ctx.update.execute({
        orgId: TEST_ORG_ID,
        workflowId: a.id,
        principal,
        body: { spec: subflowSpec(b.id) },
      }),
    ).rejects.toThrow(WorkflowValidation);
    await expect(
      ctx.publish.execute({
        orgId: TEST_ORG_ID,
        workflowId: a.id,
        principal,
        body: { spec: subflowSpec(b.id) },
      }),
    ).rejects.toThrow(WorkflowValidation);

    const idA = crypto.randomUUID();
    const idB = crypto.randomUUID();
    await seedPublished(ctx, idA, 'seed-a', subflowSpec(idB));
    await seedPublished(ctx, idB, 'seed-b', subflowSpec(idA));
    const document = await new ExportWorkflowUseCase(ctx.repository).execute({
      orgId: TEST_ORG_ID,
      workflowId: idA,
    });
    const importer = new ImportWorkflowUseCase(
      ctx.repository,
      ctx.validator,
      ctx.actors,
      ctx.audit,
      ctx.events,
    );
    await expect(
      importer.execute({
        orgId: TEST_ORG_ID,
        principal,
        body: { document, slug: 'imported-cycle' },
      }),
    ).rejects.toThrow(WorkflowValidation);
  });

  test('allows non-cyclic shared subflow dependencies', async () => {
    const ctx = setup();
    const targetId = crypto.randomUUID();
    const leftId = crypto.randomUUID();
    const rightId = crypto.randomUUID();
    await seedPublished(ctx, targetId, 'shared-target', minimalSpec('Target'));
    await seedPublished(ctx, leftId, 'left', subflowSpec(targetId));
    await seedPublished(ctx, rightId, 'right', subflowSpec(targetId));
    const validation = await ctx.validate.execute({
      orgId: TEST_ORG_ID,
      spec: {
        meta: { name: 'Diamond parent' },
        graph: {
          nodes: [
            { id: 'start', type: 'start' },
            { id: 'left', type: 'subflow', workflowId: leftId, inputs: {} },
            { id: 'right', type: 'subflow', workflowId: rightId, inputs: {} },
            { id: 'done', type: 'end' },
          ],
          edges: [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'left' },
            { id: 'e2', from: 'left', fromHandle: 'out', to: 'right' },
            { id: 'e3', from: 'right', fromHandle: 'out', to: 'done' },
          ],
        },
      },
    });
    expect(validation).toEqual({ valid: true, issues: [] });
  });
});
