import { describe, expect, test } from 'bun:test';
import { type WorkflowSpec, WorkflowSpecSchema } from '@harnesys/contracts';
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
  StubSecretStore,
  StubWorkflowActors,
  subflowSpec,
  TEST_ORG_ID,
  TEST_SUBFLOW_ID,
  TEST_USER_ID,
} from './workflow-test.fixtures.ts';
import { StubMemorySettings, StubModels, StubProviders } from './workflow-test.model-stubs.ts';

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
  const secrets = new StubSecretStore();
  const providers = new StubProviders();
  const models = new StubModels();
  const memorySettings = new StubMemorySettings();
  return {
    secrets,
    providers,
    models,
    memorySettings,
    create: new CreateWorkflowUseCase(repository, validator, actors, audit),
    publish: new PublishWorkflowUseCase(repository, validator, actors, audit),
    preflight: new PreflightWorkflowUseCase(
      repository,
      validator,
      secrets,
      providers,
      models,
      memorySettings,
    ),
  };
}

function twoScriptSpec(env?: Record<string, string>): WorkflowSpec {
  return WorkflowSpecSchema.parse({
    meta: { name: 'Child scripts' },
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'first', type: 'script', command: 'echo first' },
        {
          id: 'second',
          type: 'script',
          command: 'echo second',
          ...(env === undefined ? {} : { env }),
        },
        { id: 'done', type: 'end' },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'first' },
        { id: 'e2', from: 'first', fromHandle: 'out', to: 'second' },
        { id: 'e3', from: 'second', fromHandle: 'out', to: 'done' },
      ],
    },
  });
}

function vaultScriptSpec(): WorkflowSpec {
  return WorkflowSpecSchema.parse({
    meta: { name: 'Vault script' },
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'run',
          type: 'script',
          command: 'echo',
          env: {
            API_KEY: 'secret:API_KEY',
            URL: `https://api/\${var:HOST}/v1`,
          },
        },
        { id: 'done', type: 'end' },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'run' },
        { id: 'e2', from: 'run', fromHandle: 'out', to: 'done' },
      ],
    },
  });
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
    expect(bySpec.steps).toEqual({ kind: 'exact', value: 0 });
    expect(bySpec.confirmationRequired).toBe(false);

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
    const draftTarget = await ctx.preflight.execute({
      orgId: TEST_ORG_ID,
      body: { spec: subflowSpec(target.id), inputs: {} },
    });
    expect(
      draftTarget.warnings.some((warning) => warning.code === 'subflow_dependency_missing'),
    ).toBe(true);
    await ctx.publish.execute({
      orgId: TEST_ORG_ID,
      workflowId: target.id,
      principal,
      body: {},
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

  test('expands subflow scripts, confirmation and vault warnings recursively', async () => {
    const ctx = setup();
    const child = await ctx.create.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: {
        name: 'Child scripts',
        slug: 'child-scripts',
        spec: twoScriptSpec({ TOKEN: 'secret:NOPE' }),
      },
    });
    await ctx.publish.execute({
      orgId: TEST_ORG_ID,
      workflowId: child.id,
      principal,
      body: {},
    });
    const parent = await ctx.preflight.execute({
      orgId: TEST_ORG_ID,
      body: { spec: subflowSpec(child.id), inputs: {} },
    });
    expect(parent.scripts).toHaveLength(2);
    expect(parent.scripts.map((script) => script.command)).toEqual(['echo first', 'echo second']);
    expect(parent.confirmationRequired).toBe(true);
    expect(parent.agentCalls).toEqual({ kind: 'exact', value: 0 });
    expect(parent.warnings).toContainEqual(
      expect.objectContaining({
        code: 'vault_secret_missing',
        severity: 'error',
        nodeId: 'second',
      }),
    );
  });

  test('includes nested subflow decision preflight warnings', async () => {
    const ctx = setup();
    const openrouter = ctx.providers.add(TEST_ORG_ID, {
      name: 'OpenRouter',
      driver: 'openrouter',
    });
    ctx.models.add(TEST_ORG_ID, { providerId: openrouter.id, name: 'pplx', kind: 'decision' });
    const childSpec = WorkflowSpecSchema.parse({
      meta: { name: 'Child decision' },
      graph: {
        nodes: [
          { id: 'start', type: 'start' },
          {
            id: 'judge',
            type: 'decision',
            state: 'Locate the defect',
            images: ['data:image/png;base64,iVBORw0KGgo='],
            model: { provider: 'OpenRouter', model: 'pplx' },
            questions: { where: { type: 'box', instructions: 'Where is the defect?' } },
          },
          { id: 'done', type: 'end' },
        ],
        edges: [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'judge' },
          { id: 'e2', from: 'judge', fromHandle: 'out', to: 'done' },
        ],
      },
    });
    const child = await ctx.create.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { name: 'Child decision', slug: 'child-decision', spec: childSpec },
    });
    await ctx.publish.execute({
      orgId: TEST_ORG_ID,
      workflowId: child.id,
      principal,
      body: {},
    });
    const parent = await ctx.preflight.execute({
      orgId: TEST_ORG_ID,
      body: { spec: subflowSpec(child.id), inputs: {} },
    });
    expect(parent.warnings).toContainEqual(
      expect.objectContaining({
        code: 'decision_box_unsupported',
        severity: 'error',
        nodeId: 'judge',
      }),
    );
    expect(parent.confirmationRequired).toBe(true);
  });

  test('warns when script env vault references are missing and clears once seeded', async () => {
    const ctx = setup();
    const spec = vaultScriptSpec();
    const missing = await ctx.preflight.execute({
      orgId: TEST_ORG_ID,
      body: { spec, inputs: {} },
    });
    const vaultWarnings = missing.warnings.filter(
      (warning) => warning.code === 'vault_secret_missing',
    );
    expect(vaultWarnings).toHaveLength(2);
    expect(vaultWarnings).toContainEqual(
      expect.objectContaining({
        code: 'vault_secret_missing',
        severity: 'error',
        nodeId: 'run',
        message:
          'vault key "secret:API_KEY" not found for script "run" env "API_KEY" — set it in the vault or fix the reference',
      }),
    );
    expect(vaultWarnings).toContainEqual(
      expect.objectContaining({
        code: 'vault_secret_missing',
        severity: 'error',
        nodeId: 'run',
        message:
          'vault key "var:HOST" not found for script "run" env "URL" — set it in the vault or fix the reference',
      }),
    );
    ctx.secrets.seed(TEST_ORG_ID, 'secret:API_KEY', 'sk-test');
    ctx.secrets.seed(TEST_ORG_ID, 'var:HOST', 'api.example.test');
    const present = await ctx.preflight.execute({
      orgId: TEST_ORG_ID,
      body: { spec, inputs: {} },
    });
    expect(present.warnings.some((warning) => warning.code === 'vault_secret_missing')).toBe(false);
  });
});
