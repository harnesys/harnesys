import { describe, expect, test } from 'bun:test';
import type { UserPrincipal } from '../../../domain/identity/principal.ts';
import {
  WorkflowNotFound,
  WorkflowVersionNotFound,
} from '../../../domain/workflow/definition/workflow-definition.error.ts';
import { PublishWorkflowUseCase } from '../versions/publish-workflow.use-case.ts';
import { CreateWorkflowUseCase } from './create-workflow.use-case.ts';
import { InMemoryWorkflowDefinitionRepository } from './in-memory-workflow-definition.repository.ts';
import { PreflightWorkflowUseCase } from './preflight-workflow.use-case.ts';
import {
  agentSpec,
  ContractsWorkflowSpecValidator,
  minimalSpec,
  RecordingOrgAudit,
  StubWorkflowActors,
  subflowSpec,
  TEST_ORG_ID,
  TEST_SUBFLOW_ID,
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
    create: new CreateWorkflowUseCase(repository, validator, actors, audit),
    publish: new PublishWorkflowUseCase(repository, validator, actors, audit),
    preflight: new PreflightWorkflowUseCase(repository, validator),
  };
}

describe('preflight workflow use-case', () => {
  test('resolves spec, workflowId and versionId targets', async () => {
    const ctx = setup();
    const created = await ctx.create.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { name: 'Audit', spec: agentSpec() },
    });
    const published = await ctx.publish.execute({
      orgId: TEST_ORG_ID,
      workflowId: created.id,
      principal,
      body: {},
    });
    const byWorkflow = await ctx.preflight.execute({
      orgId: TEST_ORG_ID,
      body: { workflowId: created.id, inputs: {} },
    });
    expect(byWorkflow.workflowId).toBe(created.id);
    expect(byWorkflow.versionId).toBe(published.version.id);
    expect(byWorkflow.agentCalls).toEqual({ kind: 'exact', value: 1 });

    const byVersion = await ctx.preflight.execute({
      orgId: TEST_ORG_ID,
      body: { versionId: published.version.id, inputs: {} },
    });
    expect(byVersion.workflowId).toBe(created.id);
    expect(byVersion.versionId).toBe(published.version.id);

    const bySpec = await ctx.preflight.execute({
      orgId: TEST_ORG_ID,
      body: { spec: minimalSpec(), inputs: {} },
    });
    expect(bySpec.workflowId).toBeUndefined();
    expect(bySpec.steps).toEqual({ kind: 'exact', value: 2 });

    await expect(
      ctx.preflight.execute({
        orgId: TEST_ORG_ID,
        body: { versionId: crypto.randomUUID(), inputs: {} },
      }),
    ).rejects.toThrow(WorkflowVersionNotFound);
    await expect(
      ctx.preflight.execute({
        orgId: TEST_ORG_ID,
        body: { workflowId: crypto.randomUUID(), inputs: {} },
      }),
    ).rejects.toThrow(WorkflowNotFound);
  });

  test('warns when subflow dependencies are missing', async () => {
    const ctx = setup();
    const missing = await ctx.preflight.execute({
      orgId: TEST_ORG_ID,
      body: { spec: subflowSpec(TEST_SUBFLOW_ID), inputs: {} },
    });
    expect(missing.warnings).toContainEqual(
      expect.objectContaining({
        code: 'subflow_dependency_missing',
        severity: 'error',
        nodeId: 'call',
      }),
    );
    const target = await ctx.create.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { name: 'Target', slug: 'target', spec: minimalSpec('Target') },
    });
    const present = await ctx.preflight.execute({
      orgId: TEST_ORG_ID,
      body: { spec: subflowSpec(target.id), inputs: {} },
    });
    expect(present.warnings.some((warning) => warning.code === 'subflow_dependency_missing')).toBe(
      false,
    );
    const missingVersion = await ctx.preflight.execute({
      orgId: TEST_ORG_ID,
      body: { spec: subflowSpec(target.id, crypto.randomUUID()), inputs: {} },
    });
    expect(missingVersion.warnings).toContainEqual(
      expect.objectContaining({ code: 'subflow_version_missing', severity: 'error' }),
    );
  });
});
