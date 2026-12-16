import { describe, expect, test } from 'bun:test';
import type { LlmModel, LlmProvider } from '../../domain/provider/llm-provider.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { ProviderValidationException } from '../../domain/provider/provider.error.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { CreateProviderModelUseCase } from './create-provider-model.use-case.ts';
import { ProviderKeys } from './provider-keys.ts';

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
  inserted: LlmModel | undefined;

  async listByProvider(): Promise<LlmModel[]> {
    return [];
  }

  async findById(): Promise<undefined> {
    return undefined;
  }

  async findByProviderAndName(): Promise<undefined> {
    return undefined;
  }

  async insert(_orgId: string, rec: LlmModel): Promise<LlmModel> {
    this.inserted = rec;
    return rec;
  }

  async update(_orgId: string, _id: string, patch: Partial<LlmModel>): Promise<LlmModel> {
    return {
      id: 'model-1',
      providerId: PROVIDER.id,
      name: 'vendor/model',
      kind: 'chat',
      metadata: {},
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      ...patch,
    };
  }

  async delete(): Promise<void> {}
}

class EmptySecrets extends SecretStorePort {
  get(): Promise<string | null> {
    return Promise.resolve(null);
  }
  set(): Promise<void> {
    return Promise.resolve();
  }
  delete(): Promise<void> {
    return Promise.resolve();
  }
  listKeys(): Promise<string[]> {
    return Promise.resolve([]);
  }
}

describe('CreateProviderModelUseCase', () => {
  const useCaseFor = (models: FakeModels) =>
    new CreateProviderModelUseCase(
      new FakeProviders(),
      models,
      new ProviderKeys(new EmptySecrets()),
    );
  test('rejects attaching a model with an unsupported kind', async () => {
    const useCase = useCaseFor(new FakeModels());
    for (const kind of ['audio', 'rerank', 'video']) {
      expect(
        useCase.execute({ orgId: ORG, providerId: PROVIDER.id, name: 'm', kind }),
      ).rejects.toThrow(ProviderValidationException);
    }
  });

  test('attaches supported kinds and defaults to chat', async () => {
    const models = new FakeModels();
    const useCase = useCaseFor(models);
    const embedded = await useCase.execute({
      orgId: ORG,
      providerId: PROVIDER.id,
      name: 'vendor/embed',
      kind: 'embed',
    });
    expect(embedded.kind).toBe('embed');
    const decision = await useCase.execute({
      orgId: ORG,
      providerId: PROVIDER.id,
      name: 'vendor/decision',
      kind: 'decision',
    });
    expect(decision.kind).toBe('decision');
    const chat = await useCase.execute({
      orgId: ORG,
      providerId: PROVIDER.id,
      name: 'vendor/chat',
    });
    expect(chat.kind).toBe('chat');
    expect(models.inserted?.kind).toBe('chat');
  });
});
