import {
  type LlmModel,
  LlmModelPort,
  type LlmProvider,
  LlmProviderPort,
} from '../../../../domain/provider/llm-provider.port.ts';
import { SecretStorePort } from '../../../../domain/secret/secret-store.port.ts';
import type { ModelCallEntry } from '../../../../domain/usage/model-call-ledger.port.ts';
import type { WorkflowDecisionStepRequest } from '../../../../domain/workflow/run/workflow-decision.port.ts';
import { WorkflowDecisionStepAdapter } from './workflow-decision.adapter.ts';

export const PNG_DATA_URL = 'data:image/png;base64,AQID';
export const ORIGINAL_FETCH = globalThis.fetch;

export type ResolveCostDep = (
  orgId: string,
  input: { model: string; modelId: string | null; usage: unknown },
) => Promise<{ costUsd: number }>;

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

export function request(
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

export function setup(
  options: { kind?: string; withProvider?: boolean; resolveCost?: ResolveCostDep } = {},
) {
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
    ...(options.resolveCost === undefined ? {} : { resolveCost: options.resolveCost }),
  });
  return { adapter, recorded };
}

export function stubDecisionFetch(body: unknown) {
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

export function decisionResponse(
  usage: Record<string, unknown> = { input_tokens: 120, output_tokens: 0, cost: 0.0004 },
): Record<string, unknown> {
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
    usage,
  };
}
