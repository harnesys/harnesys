import { describe, expect, test } from 'bun:test';
import type { LlmModel, LlmProvider } from '../../domain/provider/llm-provider.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { ProviderValidationException } from '../../domain/provider/provider.error.ts';
import { UpdateProviderModelUseCase } from './update-provider-model.use-case.ts';

const ORG = 'org-1';
const PROVIDER: LlmProvider = {
  id: 'provider-1',
  orgId: ORG,
  name: 'openrouter',
  driver: 'openrouter',
  apiUrl: null,
  apiKey: null,
  headers: {},
  enabled: true,
  maxConcurrent: null,
  rateLimits: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};
const MODEL: LlmModel = {
  id: 'model-1',
  providerId: PROVIDER.id,
  name: 'vendor/model',
  kind: 'embed',
  metadata: {},
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

class FakeProviders extends LlmProviderPort {
  async list(): Promise<LlmProvider[]> {
    return [PROVIDER];
  }

  async findById(): Promise<LlmProvider> {
    return PROVIDER;
  }

  async findByName(): Promise<LlmProvider> {
    return PROVIDER;
  }

  async insert(): Promise<LlmProvider> {
    return PROVIDER;
  }

  async update(): Promise<LlmProvider> {
    return PROVIDER;
  }

  async delete(): Promise<void> {}
}

class FakeModels extends LlmModelPort {
  async listByProvider(): Promise<LlmModel[]> {
    return [MODEL];
  }

  async findById(): Promise<LlmModel> {
    return MODEL;
  }

  async findByProviderAndName(): Promise<LlmModel> {
    return MODEL;
  }

  async insert(_orgId: string, rec: LlmModel): Promise<LlmModel> {
    return rec;
  }

  async update(_orgId: string, _id: string, patch: Partial<LlmModel>): Promise<LlmModel> {
    return { ...MODEL, ...patch };
  }

  async delete(): Promise<void> {}
}

describe('UpdateProviderModelUseCase', () => {
  test('rejects patching kind to an unsupported value', () => {
    const useCase = new UpdateProviderModelUseCase(new FakeProviders(), new FakeModels());
    expect(() =>
      useCase.execute({ orgId: ORG, providerId: PROVIDER.id, modelId: MODEL.id, kind: 'rerank' }),
    ).toThrow(ProviderValidationException);
  });

  test('patches kind between supported values', async () => {
    const useCase = new UpdateProviderModelUseCase(new FakeProviders(), new FakeModels());
    const updated = await useCase.execute({
      orgId: ORG,
      providerId: PROVIDER.id,
      modelId: MODEL.id,
      kind: 'decision',
    });
    expect(updated.kind).toBe('decision');
  });
});
