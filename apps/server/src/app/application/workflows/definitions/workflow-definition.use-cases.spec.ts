import { describe, expect, test } from 'bun:test';
import type { WorkflowSpec } from '@harnesys/contracts';
import type { UserPrincipal } from '../../../domain/identity/principal.ts';
import {
  WorkflowConflict,
  WorkflowNotFound,
  WorkflowValidation,
  WorkflowVersionNotFound,
} from '../../../domain/workflow/definition/workflow-definition.error.ts';
import { GetWorkflowVersionUseCase } from '../versions/get-workflow-version.use-case.ts';
import { ListWorkflowVersionsUseCase } from '../versions/list-workflow-versions.use-case.ts';
import { PublishWorkflowUseCase } from '../versions/publish-workflow.use-case.ts';
import { CreateWorkflowUseCase } from './create-workflow.use-case.ts';
import { DeleteWorkflowUseCase } from './delete-workflow.use-case.ts';
import { GetWorkflowUseCase } from './get-workflow.use-case.ts';
import { InMemoryWorkflowDefinitionRepository } from './in-memory-workflow-definition.repository.ts';
import { ListWorkflowsUseCase } from './list-workflows.use-case.ts';
import { UpdateWorkflowUseCase } from './update-workflow.use-case.ts';
import { ValidateWorkflowUseCase } from './validate-workflow.use-case.ts';
import {
  agentSpec,
  ContractsWorkflowSpecValidator,
  minimalSpec,
  RecordingOrgAudit,
  StubWorkflowActors,
  TEST_AGENT_ID,
  TEST_ORG_ID,
  TEST_USER_ID,
} from './workflow-test.fixtures.ts';

const principal: UserPrincipal = {
  kind: 'user',
  userId: TEST_USER_ID,
  orgId: TEST_ORG_ID,
  capabilities: ['desk.read', 'desk.write'],
};

function setup() {
  const repository = new InMemoryWorkflowDefinitionRepository();
  const validator = new ContractsWorkflowSpecValidator();
  const actors = new StubWorkflowActors();
  const audit = new RecordingOrgAudit();
  return {
    repository,
    validator,
    actors,
    audit,
    create: new CreateWorkflowUseCase(repository, validator, actors, audit),
    get: new GetWorkflowUseCase(repository),
    list: new ListWorkflowsUseCase(repository),
    update: new UpdateWorkflowUseCase(repository, validator, audit),
    delete: new DeleteWorkflowUseCase(repository, audit),
    listVersions: new ListWorkflowVersionsUseCase(repository),
    getVersion: new GetWorkflowVersionUseCase(repository),
    publish: new PublishWorkflowUseCase(repository, validator, actors, audit),
    validate: new ValidateWorkflowUseCase(validator),
  };
}

const brokenSpec = {
  meta: { name: 'Broken' },
  graph: { nodes: [], edges: [] },
} as unknown as WorkflowSpec;

function validationIssuesOf(error: unknown) {
  expect(error).toBeInstanceOf(WorkflowValidation);
  const details = (error as WorkflowValidation).details as
    | { issues?: Array<{ action?: string }> }
    | undefined;
  expect(Array.isArray(details?.issues)).toBe(true);
  const issues = details?.issues ?? [];
  expect(issues.length).toBeGreaterThan(0);
  for (const issue of issues) {
    expect(issue.action?.length ?? 0).toBeGreaterThan(0);
  }
  return issues;
}

describe('workflow definition use-cases', () => {
  test('create generates slug, draft v1, capabilities and audit', async () => {
    const ctx = setup();
    const definition = await ctx.create.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { name: 'Audit Files', tags: ['audit'], spec: agentSpec() },
    });
    expect(definition.slug).toBe('audit-files');
    expect(definition.status).toBe('draft');
    expect(definition.activeVersionId).toBeNull();
    expect(definition.draftVersionId).toBe(definition.draft?.id);
    expect(definition.versionCount).toBe(1);
    expect(definition.latestVersionNumber).toBe(1);
    expect(definition.createdBy?.id).toBe(`actor-${TEST_USER_ID}`);
    expect(definition.draft?.status).toBe('draft');
    expect(definition.draft?.versionNumber).toBe(1);
    expect(definition.draft?.inputSchema).toEqual({});
    expect(definition.draft?.capabilities.agents).toEqual([
      { agentId: TEST_AGENT_ID, nodeIds: ['ask'] },
    ]);
    expect(ctx.audit.rows.map((row) => row.action)).toEqual(['workflow_created']);

    const second = await ctx.create.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { name: 'Audit Files', spec: minimalSpec() },
    });
    expect(second.slug).toBe('audit-files-2');
  });

  test('explicit slug conflicts and invalid specs are rejected', async () => {
    const ctx = setup();
    await ctx.create.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { name: 'Audit', slug: 'audit', spec: minimalSpec() },
    });
    await expect(
      ctx.create.execute({
        orgId: TEST_ORG_ID,
        principal,
        body: { name: 'Other', slug: 'audit', spec: minimalSpec() },
      }),
    ).rejects.toThrow(WorkflowConflict);
    await expect(
      ctx.create.execute({
        orgId: TEST_ORG_ID,
        principal,
        body: {
          name: 'Broken',
          spec: JSON.parse(
            '{"meta":{"name":"Broken"},"graph":{"nodes":[],"edges":[]}}',
          ) as WorkflowSpec,
        },
      }),
    ).rejects.toThrow(WorkflowValidation);
  });

  test('update edits the draft in place and creates a new draft after publish', async () => {
    const ctx = setup();
    const created = await ctx.create.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { name: 'Audit', spec: minimalSpec() },
    });
    const firstVersionId = created.draft?.id ?? '';
    const updated = await ctx.update.execute({
      orgId: TEST_ORG_ID,
      workflowId: created.id,
      principal,
      body: { spec: agentSpec(), tags: ['updated'] },
    });
    expect(updated.tags).toEqual(['updated']);
    expect(updated.versionCount).toBe(1);
    expect(updated.draft?.id).toBe(firstVersionId);
    expect(updated.draft?.capabilities.agents).toHaveLength(1);

    const published = await ctx.publish.execute({
      orgId: TEST_ORG_ID,
      workflowId: created.id,
      principal,
      body: { changeNote: 'first' },
    });
    expect(published.version.status).toBe('published');
    expect(published.version.changeNote).toBe('first');
    expect(published.version.publishedBy?.id).toBe(`actor-${TEST_USER_ID}`);
    expect(published.definition.status).toBe('active');
    expect(published.definition.activeVersionId).toBe(firstVersionId);
    expect(published.definition.draftVersionId).toBeNull();

    const edited = await ctx.update.execute({
      orgId: TEST_ORG_ID,
      workflowId: created.id,
      principal,
      body: { spec: minimalSpec() },
    });
    expect(edited.versionCount).toBe(2);
    expect(edited.draft?.versionNumber).toBe(2);
    expect(edited.activeVersion?.id).toBe(firstVersionId);
    expect(edited.activeVersion?.spec).toEqual(agentSpec());
    expect(edited.draft?.spec).toEqual(minimalSpec());
  });

  test('publish without draft requires a spec and publishes new immutable versions', async () => {
    const ctx = setup();
    const created = await ctx.create.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { name: 'Audit', spec: minimalSpec() },
    });
    await ctx.publish.execute({
      orgId: TEST_ORG_ID,
      workflowId: created.id,
      principal,
      body: {},
    });
    await expect(
      ctx.publish.execute({
        orgId: TEST_ORG_ID,
        workflowId: created.id,
        principal,
        body: {},
      }),
    ).rejects.toThrow(WorkflowConflict);

    const rolledBack = await ctx.publish.execute({
      orgId: TEST_ORG_ID,
      workflowId: created.id,
      principal,
      body: { spec: agentSpec(), changeNote: 'rollback as new version' },
    });
    expect(rolledBack.version.versionNumber).toBe(2);
    expect(rolledBack.version.changeNote).toBe('rollback as new version');
    const versions = await ctx.listVersions.execute({
      orgId: TEST_ORG_ID,
      workflowId: created.id,
    });
    expect(versions.map((version) => version.versionNumber)).toEqual([2, 1]);
    expect(versions[0]?.status).toBe('published');
    expect(versions[1]?.status).toBe('published');
    expect(versions[1]?.contentHash).not.toBe(versions[0]?.contentHash);
  });

  test('publish can save an updated draft spec before publishing', async () => {
    const ctx = setup();
    const created = await ctx.create.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { name: 'Audit', spec: minimalSpec() },
    });
    const published = await ctx.publish.execute({
      orgId: TEST_ORG_ID,
      workflowId: created.id,
      principal,
      body: { spec: agentSpec(), changeNote: 'with agents' },
    });
    expect(published.version.versionNumber).toBe(1);
    expect(published.version.capabilities.agents).toHaveLength(1);
    expect(published.version.changeNote).toBe('with agents');
  });

  test('validate and create/update/publish errors include actionable issues', async () => {
    const ctx = setup();
    const validation = await ctx.validate.execute({ orgId: TEST_ORG_ID, spec: brokenSpec });
    expect(validation.valid).toBe(false);
    expect(validation.issues.length).toBeGreaterThan(0);
    for (const issue of validation.issues) {
      expect(issue.action?.length ?? 0).toBeGreaterThan(0);
    }

    const created = await ctx.create.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { name: 'Audit', spec: minimalSpec() },
    });

    let createError: unknown;
    try {
      await ctx.create.execute({
        orgId: TEST_ORG_ID,
        principal,
        body: { name: 'Broken create', spec: brokenSpec },
      });
    } catch (error) {
      createError = error;
    }
    validationIssuesOf(createError);

    let updateError: unknown;
    try {
      await ctx.update.execute({
        orgId: TEST_ORG_ID,
        workflowId: created.id,
        principal,
        body: { spec: brokenSpec },
      });
    } catch (error) {
      updateError = error;
    }
    validationIssuesOf(updateError);

    let publishError: unknown;
    try {
      await ctx.publish.execute({
        orgId: TEST_ORG_ID,
        workflowId: created.id,
        principal,
        body: { spec: brokenSpec },
      });
    } catch (error) {
      publishError = error;
    }
    validationIssuesOf(publishError);
  });

  test('delete archives a definition idempotently and keeps versions', async () => {
    const ctx = setup();
    const created = await ctx.create.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { name: 'Audit', spec: minimalSpec() },
    });
    const archived = await ctx.delete.execute({
      orgId: TEST_ORG_ID,
      workflowId: created.id,
      principal,
    });
    expect(archived.status).toBe('archived');
    expect(archived.versionCount).toBe(1);
    expect(await ctx.list.execute({ orgId: TEST_ORG_ID, query: {} })).toEqual([]);
    expect(
      (await ctx.list.execute({ orgId: TEST_ORG_ID, query: { status: 'archived' } })).map(
        (item) => item.id,
      ),
    ).toEqual([created.id]);
    await ctx.delete.execute({
      orgId: TEST_ORG_ID,
      workflowId: created.id,
      principal,
    });
    expect(ctx.audit.rows.filter((row) => row.action === 'workflow_archived')).toHaveLength(1);
  });

  test('list/get/version lookups and not found errors', async () => {
    const ctx = setup();
    const first = await ctx.create.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { name: 'Audit', tags: ['security'], spec: minimalSpec() },
    });
    const second = await ctx.create.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { name: 'Release', tags: ['ops'], spec: minimalSpec() },
    });
    const all = await ctx.list.execute({ orgId: TEST_ORG_ID, query: {} });
    expect(all).toHaveLength(2);
    const byQuery = await ctx.list.execute({
      orgId: TEST_ORG_ID,
      query: { query: 'audit' },
    });
    expect(byQuery.map((item) => item.id)).toEqual([first.id]);
    const byTag = await ctx.list.execute({
      orgId: TEST_ORG_ID,
      query: { tag: 'ops' },
    });
    expect(byTag.map((item) => item.id)).toEqual([second.id]);
    const byStatus = await ctx.list.execute({
      orgId: TEST_ORG_ID,
      query: { status: 'active' },
    });
    expect(byStatus).toEqual([]);

    const loaded = await ctx.get.execute({ orgId: TEST_ORG_ID, workflowId: first.id });
    expect(loaded.id).toBe(first.id);
    const versionId = loaded.draft?.id ?? '';
    const version = await ctx.getVersion.execute({
      orgId: TEST_ORG_ID,
      workflowId: first.id,
      versionId,
    });
    expect(version.id).toBe(versionId);

    await expect(
      ctx.get.execute({ orgId: TEST_ORG_ID, workflowId: crypto.randomUUID() }),
    ).rejects.toThrow(WorkflowNotFound);
    await expect(
      ctx.getVersion.execute({
        orgId: TEST_ORG_ID,
        workflowId: first.id,
        versionId: crypto.randomUUID(),
      }),
    ).rejects.toThrow(WorkflowVersionNotFound);
    await expect(
      ctx.listVersions.execute({ orgId: TEST_ORG_ID, workflowId: crypto.randomUUID() }),
    ).rejects.toThrow(WorkflowNotFound);
  });
});
