import { describe, expect, test } from 'bun:test';
import type { WorkflowSpec } from '@harnesys/contracts';
import type { UserPrincipal } from '../../../domain/identity/principal.ts';
import {
  WorkflowConflict,
  WorkflowTemplateNotFound,
  WorkflowValidation,
} from '../../../domain/workflow/definition/workflow-definition.error.ts';
import { CreateWorkflowTemplateUseCase } from '../templates/create-workflow-template.use-case.ts';
import { InstantiateWorkflowTemplateUseCase } from '../templates/instantiate-workflow-template.use-case.ts';
import { ListWorkflowTemplatesUseCase } from '../templates/list-workflow-templates.use-case.ts';
import { InMemoryWorkflowDefinitionRepository } from './in-memory-workflow-definition.repository.ts';
import { InMemoryWorkflowTemplateRepository } from './in-memory-workflow-template.repository.ts';
import {
  agentSpec,
  ContractsWorkflowSpecValidator,
  minimalSpec,
  RecordingOrgAudit,
  RecordingWorkflowDefinitionEvents,
  StubBundledTemplates,
  StubWorkflowActors,
  TEST_ORG_ID,
  TEST_USER_ID,
  testTemplate,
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
  const orgTemplates = new InMemoryWorkflowTemplateRepository();
  const bundled = new StubBundledTemplates([
    testTemplate('bundled:audit', 'bundled', 'Audit'),
    testTemplate('bundled:release', 'bundled', 'Release', ['release']),
  ]);
  return {
    repository,
    validator,
    actors,
    audit,
    events,
    orgTemplates,
    bundled,
    createTemplate: new CreateWorkflowTemplateUseCase(
      orgTemplates,
      validator,
      actors,
      audit,
      events,
    ),
    listTemplates: new ListWorkflowTemplatesUseCase(orgTemplates, bundled),
    instantiate: new InstantiateWorkflowTemplateUseCase(
      repository,
      orgTemplates,
      bundled,
      validator,
      actors,
      audit,
      events,
    ),
  };
}

describe('workflow template use-cases', () => {
  test('creates and lists bundled plus org templates with filters', async () => {
    const ctx = setup();
    const created = await ctx.createTemplate.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: {
        name: 'My Audit',
        description: 'custom',
        tags: ['audit', 'mine'],
        spec: minimalSpec(),
      },
    });
    expect(created.source).toBe('org');
    expect(created.createdBy?.id).toBe(`actor-${TEST_USER_ID}`);
    expect(ctx.audit.rows.at(-1)?.action).toBe('workflow_template_created');
    expect(ctx.events.events).toEqual([
      {
        type: 'template',
        action: 'template_created',
        orgId: TEST_ORG_ID,
        templateId: created.id,
        template: created,
        at: expect.any(String),
      },
    ]);

    const all = await ctx.listTemplates.execute({ orgId: TEST_ORG_ID, query: {} });
    expect(all.map((template) => template.id)).toEqual([
      'bundled:audit',
      'bundled:release',
      created.id,
    ]);
    const byQuery = await ctx.listTemplates.execute({
      orgId: TEST_ORG_ID,
      query: { query: 'custom' },
    });
    expect(byQuery.map((template) => template.id)).toEqual([created.id]);
    const byTag = await ctx.listTemplates.execute({
      orgId: TEST_ORG_ID,
      query: { tag: 'audit' },
    });
    expect(byTag.map((template) => template.id)).toEqual(['bundled:audit', created.id]);
    const eventsBeforeErrors = ctx.events.events.length;
    await expect(
      ctx.createTemplate.execute({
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
    expect(ctx.events.events).toHaveLength(eventsBeforeErrors);
  });

  test('instantiate creates a draft workflow from bundled or org template', async () => {
    const ctx = setup();
    const instantiated = await ctx.instantiate.execute({
      orgId: TEST_ORG_ID,
      templateId: 'bundled:audit',
      principal,
      body: {},
    });
    expect(instantiated.slug).toBe('audit');
    expect(instantiated.name).toBe('Audit');
    expect(instantiated.status).toBe('draft');
    expect(instantiated.draft?.spec).toEqual(minimalSpec('Audit'));
    expect(ctx.audit.rows.at(-1)?.action).toBe('workflow_instantiated_from_template');
    expect(ctx.events.events.at(-1)).toMatchObject({
      type: 'definition',
      action: 'instantiated',
      orgId: TEST_ORG_ID,
      workflowId: instantiated.id,
      definition: instantiated,
      version: instantiated.draft,
      versionId: instantiated.draft?.id,
      at: instantiated.updatedAt,
    });

    const orgTemplate = await ctx.createTemplate.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { name: 'Org flow', description: 'org', tags: ['org'], spec: minimalSpec('Org') },
    });
    const overridden = await ctx.instantiate.execute({
      orgId: TEST_ORG_ID,
      templateId: orgTemplate.id,
      principal,
      body: {
        name: 'Custom audit',
        slug: 'custom-audit',
        description: 'override',
        tags: ['override'],
        specOverride: agentSpec(),
      },
    });
    expect(overridden.slug).toBe('custom-audit');
    expect(overridden.name).toBe('Custom audit');
    expect(overridden.draft?.spec.meta.name).toBe('Custom audit');
    expect(overridden.description).toBe('override');
    expect(overridden.tags).toEqual(['override']);
    expect(overridden.draft?.capabilities.agents).toHaveLength(1);

    const eventsBeforeErrors = ctx.events.events.length;
    await expect(
      ctx.instantiate.execute({
        orgId: TEST_ORG_ID,
        templateId: orgTemplate.id,
        principal,
        body: { slug: 'custom-audit' },
      }),
    ).rejects.toThrow(WorkflowConflict);
    await expect(
      ctx.instantiate.execute({
        orgId: TEST_ORG_ID,
        templateId: orgTemplate.id,
        principal,
        body: { slug: 'Bad Slug' },
      }),
    ).rejects.toThrow(WorkflowValidation);
    await expect(
      ctx.instantiate.execute({
        orgId: TEST_ORG_ID,
        templateId: 'bundled:missing',
        principal,
        body: {},
      }),
    ).rejects.toThrow(WorkflowTemplateNotFound);
    expect(ctx.events.events).toHaveLength(eventsBeforeErrors);
  });
});
