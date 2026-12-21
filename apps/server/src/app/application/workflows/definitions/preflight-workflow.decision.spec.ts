import { describe, expect, test } from 'bun:test';
import { type WorkflowSpec, WorkflowSpecSchema } from '@harnesys/contracts';
import { InMemoryWorkflowDefinitionRepository } from './in-memory-workflow-definition.repository.ts';
import { PreflightWorkflowUseCase } from './preflight-workflow.use-case.ts';
import {
  ContractsWorkflowSpecValidator,
  StubSecretStore,
  TEST_ORG_ID,
} from './workflow-test.fixtures.ts';
import { StubMemorySettings, StubModels, StubProviders } from './workflow-test.model-stubs.ts';

const PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgo=';

function setup() {
  const repository = new InMemoryWorkflowDefinitionRepository();
  const validator = new ContractsWorkflowSpecValidator();
  const secrets = new StubSecretStore();
  const providers = new StubProviders();
  const models = new StubModels();
  const memorySettings = new StubMemorySettings();
  return {
    secrets,
    providers,
    models,
    memorySettings,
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

function decisionSpec(
  questions: Record<string, Record<string, unknown>>,
  model?: { provider: string; model: string },
  withImage = false,
): WorkflowSpec {
  return WorkflowSpecSchema.parse({
    meta: { name: 'Decision' },
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'judge',
          type: 'decision',
          state: 'Check the artifact',
          ...(withImage ? { images: [PNG_DATA_URL] } : {}),
          ...(model === undefined ? {} : { model }),
          questions,
        },
        { id: 'done', type: 'end' },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'judge' },
        { id: 'e2', from: 'judge', fromHandle: 'out', to: 'done' },
      ],
    },
  });
}

function boxDecisionSpec(model?: { provider: string; model: string }): WorkflowSpec {
  return decisionSpec(
    { where: { type: 'box', instructions: 'Where is the defect?' } },
    model,
    true,
  );
}

describe('preflight workflow decision models', () => {
  test('flags box decisions on an openrouter model and allows typesafe providers', async () => {
    const ctx = setup();
    const openrouter = ctx.providers.add(TEST_ORG_ID, {
      name: 'OpenRouter',
      driver: 'openrouter',
    });
    ctx.models.add(TEST_ORG_ID, { providerId: openrouter.id, name: 'pplx', kind: 'decision' });
    const unsupported = await ctx.preflight.execute({
      orgId: TEST_ORG_ID,
      body: {
        spec: boxDecisionSpec({ provider: 'OpenRouter', model: 'pplx' }),
        inputs: {},
      },
    });
    expect(unsupported.warnings).toContainEqual({
      code: 'decision_box_unsupported',
      severity: 'error',
      nodeId: 'judge',
      message:
        'decision "judge" has a box question but model "OpenRouter/pplx" (driver "openrouter") does not support box questions; use a typesafe decision provider (Alibaba/Qwen) or remove the box question',
    });

    const alibaba = ctx.providers.add(TEST_ORG_ID, { name: 'Alibaba', driver: 'alibaba' });
    ctx.models.add(TEST_ORG_ID, {
      providerId: alibaba.id,
      name: 'qwen-vl',
      kind: 'decision',
    });
    const supported = await ctx.preflight.execute({
      orgId: TEST_ORG_ID,
      body: {
        spec: boxDecisionSpec({ provider: 'Alibaba', model: 'qwen-vl' }),
        inputs: {},
      },
    });
    expect(supported.warnings.filter((warning) => warning.code.startsWith('decision_'))).toEqual(
      [],
    );
  });

  test('resolves default box decision model from memory settings and reports missing models', async () => {
    const ctx = setup();
    const missing = await ctx.preflight.execute({
      orgId: TEST_ORG_ID,
      body: { spec: boxDecisionSpec(), inputs: {} },
    });
    expect(missing.warnings).toContainEqual(
      expect.objectContaining({
        code: 'decision_model_unavailable',
        severity: 'error',
        nodeId: 'judge',
      }),
    );

    const openrouter = ctx.providers.add(TEST_ORG_ID, {
      name: 'OpenRouter',
      driver: 'openrouter',
    });
    const model = ctx.models.add(TEST_ORG_ID, {
      providerId: openrouter.id,
      name: 'pplx',
      kind: 'decision',
    });
    await ctx.memorySettings.setDecisionModelId(TEST_ORG_ID, model.id);
    const unsupported = await ctx.preflight.execute({
      orgId: TEST_ORG_ID,
      body: { spec: boxDecisionSpec(), inputs: {} },
    });
    expect(unsupported.warnings).toContainEqual(
      expect.objectContaining({
        code: 'decision_box_unsupported',
        severity: 'error',
        nodeId: 'judge',
        message: expect.stringContaining('driver "openrouter"'),
      }),
    );
    expect(
      unsupported.warnings.some((warning) => warning.code === 'decision_model_unavailable'),
    ).toBe(false);

    const explicitMissing = await ctx.preflight.execute({
      orgId: TEST_ORG_ID,
      body: {
        spec: boxDecisionSpec({ provider: 'OpenRouter', model: 'unknown' }),
        inputs: {},
      },
    });
    expect(explicitMissing.warnings).toContainEqual(
      expect.objectContaining({
        code: 'decision_model_unavailable',
        severity: 'error',
        nodeId: 'judge',
        message: expect.stringContaining('OpenRouter/unknown'),
      }),
    );
  });

  test('does not flag non-box decisions on openrouter', async () => {
    const ctx = setup();
    const openrouter = ctx.providers.add(TEST_ORG_ID, {
      name: 'OpenRouter',
      driver: 'openrouter',
    });
    ctx.models.add(TEST_ORG_ID, { providerId: openrouter.id, name: 'pplx', kind: 'decision' });
    const result = await ctx.preflight.execute({
      orgId: TEST_ORG_ID,
      body: {
        spec: decisionSpec(
          { pass: { type: 'boolean', instructions: 'Is it good?' } },
          { provider: 'OpenRouter', model: 'pplx' },
        ),
        inputs: {},
      },
    });
    expect(result.warnings.filter((warning) => warning.code.startsWith('decision_'))).toEqual([]);
  });
});
