import { afterEach, describe, expect, test } from 'bun:test';
import {
  type LlmModel,
  LlmModelPort,
  type LlmProvider,
  LlmProviderPort,
} from '../../../../domain/provider/llm-provider.port.ts';
import { SecretStorePort } from '../../../../domain/secret/secret-store.port.ts';
import type { ModelCallEntry } from '../../../../domain/usage/model-call-ledger.port.ts';
import {
  WorkflowDecisionStepError,
  type WorkflowDecisionStepRequest,
} from '../../../../domain/workflow/run/workflow-decision.port.ts';
import { WorkflowDecisionStepAdapter } from './workflow-decision.adapter.ts';

const PNG_DATA_URL = 'data:image/png;base64,AQID';
const ORIGINAL_FETCH = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = ORIGINAL_FETCH;
});

class FakeProviders extends LlmProviderPort {
  rows: LlmProvider[] = [];
  override async list(orgId: string): Promise<LlmProvider[]> {
    return this.rows.filter((row) => row.orgId === orgId);
  }
  override async findById(orgId: string, id: string): Promise<LlmProvider | undefined> {
    return this.rows.find((row) => row.orgId === orgId && row.id === id);
  }
  override async findByName(orgId: string, name: string): Promise<LlmProvider | undefined> {
    return this.rows.find((row) => row.orgId === orgId && row.name === name);
  }
  override async insert(rec: LlmProvider): Promise<LlmProvider> {
    this.rows.push(rec);
    return rec;
  }
  override async update(): Promise<LlmProvider> {
    throw new Error('not used');
  }
  override async delete(): Promise<void> {}
}

class FakeModels extends LlmModelPort {
  rows: LlmModel[] = [];
  override async listByProvider(_orgId: string, providerId: string): Promise<LlmModel[]> {
    return this.rows.filter((row) => row.providerId === providerId);
  }
  override async findById(_orgId: string, id: string): Promise<LlmModel | undefined> {
    return this.rows.find((row) => row.id === id);
  }
  override async findByProviderAndName(
    _orgId: string,
    providerId: string,
    name: string,
  ): Promise<LlmModel | undefined> {
    return this.rows.find((row) => row.providerId === providerId && row.name === name);
  }
  override async insert(_orgId: string, rec: LlmModel): Promise<LlmModel> {
    this.rows.push({ ...rec, id: rec.id });
    return rec;
  }
  override async update(): Promise<LlmModel> {
    throw new Error('not used');
  }
  override async delete(): Promise<void> {}
}

class FakeSecrets extends SecretStorePort {
  override async get(): Promise<string | null> {
    return null;
  }
  override async set(): Promise<void> {}
  override async delete(): Promise<void> {}
  override async listKeys(): Promise<string[]> {
    return [];
  }
}

function provider(orgId = 'org-1'): LlmProvider {
  return {
    id: 'provider-1',
    orgId,
    name: 'openrouter',
    driver: 'openrouter',
    apiUrl: null,
    apiKey: 'test-key',
    headers: {},
    enabled: true,
    maxConcurrent: null,
    rateLimits: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function model(kind: string): LlmModel {
  return {
    id: 'model-1',
    providerId: 'provider-1',
    name: 'decider',
    kind,
    metadata: {},
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function request(
  overrides: Partial<WorkflowDecisionStepRequest> = {},
): WorkflowDecisionStepRequest {
  return {
    orgId: 'org-1',
    runId: 'wf-run-1',
    workflowRunId: 'wf-run-1',
    nodeId: 'judge',
    pathKey: 'root/decision:judge',
    attempt: 1,
    state: 'check this',
    questions: {
      pass: { type: 'boolean', instructions: 'Pass?' },
      team: {
        type: 'choice',
        instructions: 'Which team?',
        criteria: { billing: 'Billing', sales: 'Sales' },
      },
    },
    ...overrides,
  };
}

function setup(options: { kind?: string; withProvider?: boolean } = {}) {
  const providers = new FakeProviders();
  const models = new FakeModels();
  if (options.withProvider !== false) {
    providers.rows.push(provider());
    models.rows.push(model(options.kind ?? 'decision'));
  }
  const recorded: Array<{ orgId: string; entry: ModelCallEntry }> = [];
  const adapter = new WorkflowDecisionStepAdapter({
    providers,
    models,
    secrets: new FakeSecrets(),
    record: async (orgId, entry) => {
      recorded.push({ orgId, entry });
    },
  });
  return { adapter, recorded };
}

function stubDecisionFetch(body: unknown) {
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  return calls;
}

function decisionResponse(): Record<string, unknown> {
  return {
    id: 'dec-1',
    model: 'decider',
    answers: {
      pass: { type: 'noul', noul: 0.82 },
      team: {
        type: 'choice',
        choice: 'billing',
        probabilities: { billing: 0.9, sales: 0.1 },
        confidence: 0.9,
      },
    },
    usage: { input_tokens: 120, output_tokens: 0, cost: 0.0004 },
  };
}

describe('WorkflowDecisionStepAdapter', () => {
  test('resolves the explicit model, sends decoded image parts and records usage', async () => {
    const { adapter, recorded } = setup();
    const calls = stubDecisionFetch(decisionResponse());
    const output = await adapter.evaluate(
      request({
        state: { summary: 'ok' },
        images: [PNG_DATA_URL],
        model: { provider: 'openrouter', model: 'decider' },
      }),
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://openrouter.ai/api/alpha/decisions');
    const body = JSON.parse(String(calls[0]?.init?.body)) as Record<string, unknown>;
    expect(body.state).toEqual([
      { type: 'json', value: { summary: 'ok' } },
      { type: 'image_url', image_url: { url: PNG_DATA_URL } },
    ]);
    expect(output).toEqual({
      answers: {
        pass: { type: 'boolean', probability: 0.82 },
        team: {
          type: 'choice',
          choice: 'billing',
          probabilities: { billing: 0.9, sales: 0.1 },
        },
      },
      confidence: { team: 0.9 },
      legend: {},
      usage: { inputTokens: 120, outputTokens: 0, totalTokens: 120, cost: 0.0004 },
      warnings: [],
      modelId: 'decider',
      model: { provider: 'openrouter', model: 'decider' },
    });
    expect(recorded).toHaveLength(1);
    expect(recorded[0]?.orgId).toBe('org-1');
    expect(recorded[0]?.entry).toMatchObject({
      kind: 'decision',
      purpose: 'workflow.decision',
      status: 'ok',
      model: 'decider',
      modelId: 'model-1',
      agentId: null,
      threadId: null,
      runId: 'wf-run-1',
      usage: { inputTokens: 120, outputTokens: 0, totalTokens: 120, cost: 0.0004 },
    });
  });

  test('resolves the org default decision model via the pinned settings id', async () => {
    const { adapter } = setup();
    const calls = stubDecisionFetch(decisionResponse());
    const output = await adapter.evaluate(request());
    expect(calls).toHaveLength(1);
    expect(output.model).toEqual({ provider: 'openrouter', model: 'decider' });
  });

  test('rejects non-decision models with a clear message', async () => {
    const { adapter, recorded } = setup({ kind: 'chat' });
    await expect(
      adapter.evaluate(request({ model: { provider: 'openrouter', model: 'decider' } })),
    ).rejects.toMatchObject({
      code: 'decision_failed',
      message: expect.stringContaining('is kind chat, not decision'),
    });
    expect(recorded).toHaveLength(0);
  });

  test('rejects orgs without a configured decision model', async () => {
    const { adapter } = setup({ withProvider: false });
    await expect(adapter.evaluate(request())).rejects.toMatchObject({
      code: 'decision_failed',
      message: expect.stringContaining('has no decision model configured'),
    });
  });

  test('rejects unsupported or malformed image data URLs before calling the model', async () => {
    const { adapter, recorded } = setup();
    const calls = stubDecisionFetch(decisionResponse());
    await expect(
      adapter.evaluate(
        request({
          model: { provider: 'openrouter', model: 'decider' },
          images: ['data:image/gif;base64,AQID'],
        }),
      ),
    ).rejects.toMatchObject({
      code: 'decision_failed',
      message: expect.stringContaining('unsupported decision image type'),
    });
    expect(calls).toHaveLength(0);
    expect(recorded).toHaveLength(0);
  });

  test('aborts and maps timeouts to decision_timeout', async () => {
    const { adapter, recorded } = setup();
    globalThis.fetch = ((_input: string | URL | Request, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        const abort = () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        };
        if (init?.signal?.aborted === true) {
          abort();
          return;
        }
        init?.signal?.addEventListener('abort', abort, { once: true });
      })) as typeof fetch;
    const error = await adapter
      .evaluate(
        request({
          model: { provider: 'openrouter', model: 'decider' },
          timeoutMs: 5,
        }),
      )
      .then(
        () => undefined,
        (caught: unknown) => caught,
      );
    expect(error).toBeInstanceOf(WorkflowDecisionStepError);
    expect(error).toMatchObject({
      code: 'decision_timeout',
      message: expect.stringContaining('timed out after 5ms'),
      details: { timeoutMs: 5 },
    });
    expect(recorded[0]?.entry).toMatchObject({
      kind: 'decision',
      purpose: 'workflow.decision',
      status: 'error',
    });
  });
});
