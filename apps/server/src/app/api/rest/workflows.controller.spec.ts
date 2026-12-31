import { describe, expect, test } from 'bun:test';
import { CreateWorkflowUseCase } from '../../application/workflows/definitions/create-workflow.use-case.ts';
import { DeleteWorkflowUseCase } from '../../application/workflows/definitions/delete-workflow.use-case.ts';
import { ExportWorkflowUseCase } from '../../application/workflows/definitions/export-workflow.use-case.ts';
import { GetWorkflowUseCase } from '../../application/workflows/definitions/get-workflow.use-case.ts';
import { ImportWorkflowUseCase } from '../../application/workflows/definitions/import-workflow.use-case.ts';
import { InMemoryWorkflowDefinitionRepository } from '../../application/workflows/definitions/in-memory-workflow-definition.repository.ts';
import { InMemoryWorkflowTemplateRepository } from '../../application/workflows/definitions/in-memory-workflow-template.repository.ts';
import { ListWorkflowsUseCase } from '../../application/workflows/definitions/list-workflows.use-case.ts';
import { PermanentlyDeleteWorkflowUseCase } from '../../application/workflows/definitions/permanently-delete-workflow.use-case.ts';
import { PreflightWorkflowUseCase } from '../../application/workflows/definitions/preflight-workflow.use-case.ts';
import { SetWorkflowArchiveUseCase } from '../../application/workflows/definitions/set-workflow-archive.use-case.ts';
import { UpdateWorkflowUseCase } from '../../application/workflows/definitions/update-workflow.use-case.ts';
import { ValidateWorkflowUseCase } from '../../application/workflows/definitions/validate-workflow.use-case.ts';
import {
  agentSpec,
  ContractsWorkflowSpecValidator,
  minimalSpec,
  RecordingOrgAudit,
  StubBundledTemplates,
  StubSecretStore,
  StubWorkflowActors,
  TEST_ORG_ID,
  TEST_USER_ID,
  testTemplate,
} from '../../application/workflows/definitions/workflow-test.fixtures.ts';
import {
  StubMemorySettings,
  StubModels,
  StubProviders,
} from '../../application/workflows/definitions/workflow-test.model-stubs.ts';
import { CreateWorkflowTemplateUseCase } from '../../application/workflows/templates/create-workflow-template.use-case.ts';
import { InstantiateWorkflowTemplateUseCase } from '../../application/workflows/templates/instantiate-workflow-template.use-case.ts';
import { ListWorkflowTemplatesUseCase } from '../../application/workflows/templates/list-workflow-templates.use-case.ts';
import { GetWorkflowVersionUseCase } from '../../application/workflows/versions/get-workflow-version.use-case.ts';
import { ListWorkflowVersionsUseCase } from '../../application/workflows/versions/list-workflow-versions.use-case.ts';
import { PublishWorkflowUseCase } from '../../application/workflows/versions/publish-workflow.use-case.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { WorkflowsController } from './workflows.controller.ts';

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
  const orgTemplates = new InMemoryWorkflowTemplateRepository();
  const bundled = new StubBundledTemplates([testTemplate('bundled:audit', 'bundled', 'Audit')]);
  const controller = new WorkflowsController(
    new ListWorkflowsUseCase(repository),
    new GetWorkflowUseCase(repository),
    new CreateWorkflowUseCase(repository, validator, actors, audit),
    new UpdateWorkflowUseCase(repository, validator, audit),
    new DeleteWorkflowUseCase(repository, audit),
    new PermanentlyDeleteWorkflowUseCase(
      repository,
      { purgeArchivedWorkflowDefinition: async () => true },
      audit,
    ),
    new SetWorkflowArchiveUseCase(repository, audit),
    new ListWorkflowVersionsUseCase(repository),
    new GetWorkflowVersionUseCase(repository),
    new PublishWorkflowUseCase(repository, validator, actors, audit),
    new ValidateWorkflowUseCase(validator, repository),
    new PreflightWorkflowUseCase(
      repository,
      validator,
      new StubSecretStore(),
      new StubProviders(),
      new StubModels(),
      new StubMemorySettings(),
    ),
    new ExportWorkflowUseCase(repository),
    new ImportWorkflowUseCase(repository, validator, actors, audit),
    new ListWorkflowTemplatesUseCase(orgTemplates, bundled),
    new CreateWorkflowTemplateUseCase(orgTemplates, validator, actors, audit),
    new InstantiateWorkflowTemplateUseCase(
      repository,
      orgTemplates,
      bundled,
      validator,
      actors,
      audit,
    ),
  );
  return { controller };
}

describe('WorkflowsController', () => {
  test('definitions, versions, publish, validate, preflight and export', async () => {
    const { controller } = setup();
    const created = await controller.create(TEST_ORG_ID, principal, {
      name: 'Audit',
      spec: minimalSpec(),
    });
    const workflowId = created.definition.id;
    expect(created.definition.slug).toBe('audit');

    const loaded = await controller.get(TEST_ORG_ID, workflowId);
    expect(loaded.definition.id).toBe(workflowId);
    const listed = await controller.list(TEST_ORG_ID, { query: 'audit' });
    expect(listed.items.map((item) => item.id)).toEqual([workflowId]);

    const updated = await controller.update(TEST_ORG_ID, workflowId, principal, {
      spec: agentSpec(),
      tags: ['audit'],
    });
    expect(updated.definition.draft?.capabilities.agents).toHaveLength(1);

    const versions = await controller.versions(TEST_ORG_ID, workflowId);
    expect(versions.items).toHaveLength(1);
    const versionId = versions.items[0]?.id ?? '';
    const version = await controller.version(TEST_ORG_ID, workflowId, versionId);
    expect(version.version.id).toBe(versionId);

    const published = await controller.publish(TEST_ORG_ID, workflowId, principal, {
      changeNote: 'v1',
    });
    expect(published.definition.activeVersionId).toBe(versionId);
    expect(published.version.status).toBe('published');

    const validation = await controller.validate(TEST_ORG_ID, { spec: minimalSpec() });
    expect(validation).toEqual({ valid: true, issues: [] });
    const invalid = await controller.validate(TEST_ORG_ID, {
      spec: { meta: { name: 'x' }, graph: { nodes: [], edges: [] } },
    });
    expect(invalid.valid).toBe(false);
    expect(invalid.issues.length).toBeGreaterThan(0);
    for (const issue of invalid.issues) {
      expect(issue.action?.length ?? 0).toBeGreaterThan(0);
    }

    const preflight = await controller.preflight(TEST_ORG_ID, {
      workflowId,
      inputs: {},
    });
    expect(preflight.workflowId).toBe(workflowId);
    expect(preflight.versionId).toBe(versionId);
    expect(preflight.agentCalls).toEqual({ kind: 'exact', value: 1 });

    const exported = await controller.export(TEST_ORG_ID, workflowId);
    expect(exported.format).toBe('harnesys.workflow');
    expect(exported.definition.id).toBe(workflowId);

    const imported = await controller.import(TEST_ORG_ID, principal, {
      document: exported,
      slug: 'audit-copy',
    });
    expect(imported.definition.slug).toBe('audit-copy');
    expect(imported.definition.activeVersionId).not.toBeNull();
  });

  test('delete archives the definition and is idempotent', async () => {
    const { controller } = setup();
    const created = await controller.create(TEST_ORG_ID, principal, {
      name: 'Audit',
      spec: minimalSpec(),
    });
    await controller.remove(TEST_ORG_ID, created.definition.id, principal);
    const archived = await controller.get(TEST_ORG_ID, created.definition.id);
    expect(archived.definition.status).toBe('archived');
    await controller.remove(TEST_ORG_ID, created.definition.id, principal);
    expect((await controller.get(TEST_ORG_ID, created.definition.id)).definition.status).toBe(
      'archived',
    );
  });

  test('archive and unarchive routes return definition with archivedAt', async () => {
    const { controller } = setup();
    const created = await controller.create(TEST_ORG_ID, principal, {
      name: 'Audit',
      spec: minimalSpec(),
    });
    const archived = await controller.archive(TEST_ORG_ID, created.definition.id, principal);
    expect(archived.definition.status).toBe('archived');
    expect(archived.definition.archivedAt).not.toBeNull();
    expect((await controller.list(TEST_ORG_ID, {})).items).toHaveLength(0);
    expect(
      (await controller.list(TEST_ORG_ID, { includeArchived: 'true' })).items.map(
        (item) => item.id,
      ),
    ).toEqual([created.definition.id]);
    expect(
      (await controller.list(TEST_ORG_ID, { status: 'archived' })).items.map((item) => item.id),
    ).toEqual([created.definition.id]);

    const restored = await controller.unarchive(TEST_ORG_ID, created.definition.id, principal);
    expect(restored.definition.status).toBe('draft');
    expect(restored.definition.archivedAt).toBeNull();
    expect((await controller.list(TEST_ORG_ID, {})).items).toHaveLength(1);
  });

  test('templates list, create and instantiate responses', async () => {
    const { controller } = setup();
    const initial = await controller.templates(TEST_ORG_ID, {});
    expect(initial.items.map((item) => item.id)).toEqual(['bundled:audit']);

    const created = await controller.createTemplate(TEST_ORG_ID, principal, {
      name: 'Org template',
      tags: ['org'],
      spec: minimalSpec('Org template'),
    });
    expect(created.template.source).toBe('org');

    const filtered = await controller.templates(TEST_ORG_ID, { tag: 'org' });
    expect(filtered.items.map((item) => item.id)).toEqual([created.template.id]);

    const instantiated = await controller.instantiateTemplate(
      TEST_ORG_ID,
      'bundled:audit',
      principal,
      { name: 'From template', slug: 'from-template' },
    );
    expect(instantiated.definition.slug).toBe('from-template');
    expect(instantiated.definition.status).toBe('draft');
  });
});
