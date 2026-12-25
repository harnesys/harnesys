import { describe, expect, test } from 'bun:test';
import { PackRegistryPort } from '../../../../domain/capabilities/pack-registry.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../../../domain/provider/llm-provider.port.ts';
import { SecretStorePort } from '../../../../domain/secret/secret-store.port.ts';
import { WorkflowToolExecutorPort } from '../../../../domain/workflow/run/workflow-integration.port.ts';
import { WorkflowLlmStepError } from '../../../../domain/workflow/run/workflow-llm.port.ts';
import { WorkflowLlmStepAdapter } from './workflow-llm.adapter.ts';

class TestProviders extends LlmProviderPort {
  rows: Array<{
    id: string;
    orgId: string;
    name: string;
    driver: string;
    enabled: boolean;
  }> = [];
  override async list() {
    return this.rows as never;
  }
  override async findById(_orgId: string, id: string) {
    return this.rows.find((row) => row.id === id) as never;
  }
  override async findByName(_orgId: string, name: string) {
    return this.rows.find((row) => row.name === name) as never;
  }
  override async insert(): Promise<never> {
    throw new Error('not used');
  }
  override async update(): Promise<never> {
    throw new Error('not used');
  }
  override async delete() {}
}

class TestModels extends LlmModelPort {
  rows: Array<{ id: string; providerId: string; name: string; kind: string }> = [];
  override async listByProvider() {
    return this.rows as never;
  }
  override async findById(_orgId: string, id: string) {
    return this.rows.find((row) => row.id === id) as never;
  }
  override async findByProviderAndName(_orgId: string, providerId: string, name: string) {
    return this.rows.find((row) => row.providerId === providerId && row.name === name) as never;
  }
  override async insert(): Promise<never> {
    throw new Error('not used');
  }
  override async update(): Promise<never> {
    throw new Error('not used');
  }
  override async delete() {}
}

class TestSecrets extends SecretStorePort {
  override async get() {
    return null;
  }
  override async set() {}
  override async delete() {}
  override async listKeys() {
    return [];
  }
}

class TestPacks extends PackRegistryPort {
  override register() {}
  override unregister() {}
  override registrations() {
    return [
      {
        pack: {
          name: 'test',
          version: '1.0.0',
          description: 'Test pack',
          specSchema: undefined,
          meta: {
            tools: [{ name: 'echo', description: 'Echo input' }],
            skills: [],
          },
          create: () => ({ tools: [] }),
        },
      },
    ] as never;
  }
  override find() {
    return undefined;
  }
  override revision() {
    return 0;
  }
}

class TestTools extends WorkflowToolExecutorPort {
  requests: unknown[] = [];
  override async execute(input: unknown) {
    this.requests.push(input);
    return { status: 'ok' as const, output: { echoed: true } };
  }
}

function setup(
  options: {
    defaultModelId?: () => string;
    resolveCost?: (
      orgId: string,
      input: { model: string; modelId: string | null; usage: unknown },
    ) => Promise<{ costUsd: number }>;
  } = {},
) {
  const providers = new TestProviders();
  const models = new TestModels();
  const packs = new TestPacks();
  const tools = new TestTools();
  const provider = {
    id: 'provider-1',
    orgId: 'org-1',
    name: 'test',
    driver: 'openai',
    apiUrl: null,
    apiKey: null,
    headers: {},
    enabled: true,
    maxConcurrent: null,
    rateLimits: null,
    createdAt: '',
    updatedAt: '',
  };
  providers.rows.push(provider);
  const chat = {
    id: 'model-1',
    providerId: 'provider-1',
    name: 'chat',
    kind: 'chat',
    metadata: {},
    createdAt: '',
    updatedAt: '',
  };
  models.rows.push(chat);
  const records: unknown[] = [];
  const adapter = new WorkflowLlmStepAdapter({
    providers,
    models,
    secrets: new TestSecrets(),
    packs,
    tools,
    defaultModelId: options.defaultModelId ?? (() => 'model-1'),
    ...(options.resolveCost === undefined ? {} : { resolveCost: options.resolveCost }),
    record: async (_orgId, entry) => {
      records.push(entry);
    },
  });
  const trace: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const request = {
    orgId: 'org-1',
    runId: 'run-1',
    nodeId: 'translate',
    pathKey: 'root/llm:translate',
    attempt: 1,
    prompt: 'say hi',
    onTrace: (event: { type: string; payload: Record<string, unknown> }) => {
      trace.push(event);
    },
  };
  return { adapter, request, records, tools, trace };
}

describe('WorkflowLlmStepAdapter', () => {
  test('resolves the project default model, returns text and emits trace events', async () => {
    const { adapter, request, records, trace } = setup();
    const result = await adapter.run(request);
    expect(result.text).toBe('hello');
    expect(result.model).toEqual({ provider: 'test', model: 'chat' });
    expect(result.toolCalls).toBe(0);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      kind: 'chat',
      purpose: 'workflow.llm',
      status: 'ok',
      model: 'chat',
      modelId: 'model-1',
    });
    expect(trace.map((event) => event.type)).toEqual(['llm.call.started', 'llm.call.completed']);
    expect(trace[0]?.payload).toMatchObject({
      pathKey: 'root/llm:translate',
      nodeId: 'translate',
      attempt: 1,
      callIndex: 0,
      model: { provider: 'test', model: 'chat' },
    });
    expect(trace[1]?.payload).toMatchObject({
      status: 'completed',
      finishReason: 'stop',
      text: 'hello',
      toolCallCount: 0,
    });
  });

  test('resolves and emits per-call cost on model call events', async () => {
    const { adapter, request, trace } = setup({
      resolveCost: async () => ({ costUsd: 0.0125 }),
    });
    const result = await adapter.run(request);
    expect(result.usage.cost).toBe(0.0125);
    const completed = trace.find((event) => event.type === 'llm.call.completed');
    expect(completed?.payload.usage).toMatchObject({ cost: 0.0125 });
  });

  test('rejects forbidden and unknown tools before calling the model', async () => {
    const { adapter, request } = setup();
    const forbidden = await adapter.run({ ...request, tools: ['workflow_run'] }).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(forbidden).toBeInstanceOf(WorkflowLlmStepError);
    expect((forbidden as WorkflowLlmStepError).details?.code).toBe('tool_not_allowed');

    const missing = await adapter.run({ ...request, tools: ['missing_tool'] }).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(missing).toBeInstanceOf(WorkflowLlmStepError);
    expect((missing as WorkflowLlmStepError).details?.code).toBe('tool_not_found');
  });

  test('executes selected tools, emits tool trace and stops when maxToolSteps is exhausted', async () => {
    const { adapter, request, tools, trace } = setup();
    const error = await adapter.run({ ...request, tools: ['echo'], maxToolSteps: 2 }).then(
      () => undefined,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(WorkflowLlmStepError);
    expect((error as WorkflowLlmStepError).message).toContain('within 2 model calls');
    expect((error as WorkflowLlmStepError).details).toMatchObject({ toolCalls: 2 });
    expect(tools.requests).toHaveLength(1);
    expect(tools.requests[0]).toMatchObject({
      orgId: 'org-1',
      runId: 'run-1',
      name: 'echo',
    });
    const toolStarted = trace.find((event) => event.type === 'llm.tool_call.started');
    const toolCompleted = trace.find((event) => event.type === 'llm.tool_call.completed');
    expect(toolStarted?.payload).toMatchObject({
      callIndex: 0,
      name: 'echo',
      input: { msg: 'hello' },
    });
    expect(toolCompleted?.payload).toMatchObject({
      status: 'completed',
      name: 'echo',
      output: { echoed: true },
    });
    const skipped = trace.find(
      (event) => event.type === 'llm.tool_call.completed' && event.payload.status === 'skipped',
    );
    expect(skipped?.payload).toMatchObject({
      callIndex: 1,
      name: 'echo',
      input: { msg: 'hello' },
      status: 'skipped',
    });
  });

  test('fails clearly when the model is missing or no default is configured', async () => {
    const { adapter, request, records } = setup();
    const unknownModel = await adapter.run({ ...request, model: 'test/missing' }).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect((unknownModel as WorkflowLlmStepError).message).toContain('is unavailable');

    const noDefaultEnv = setup({ defaultModelId: () => '' });
    const noDefault = await noDefaultEnv.adapter.run(noDefaultEnv.request).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect((noDefault as WorkflowLlmStepError).message).toContain('no default model');
    expect(records).toHaveLength(0);
    expect(noDefaultEnv.records).toHaveLength(0);
  });
});
