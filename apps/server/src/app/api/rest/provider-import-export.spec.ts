import { describe, expect, test } from 'bun:test';
import { CreateProviderUseCase } from '../../application/providers/create-provider.use-case.ts';
import { ExportProvidersUseCase } from '../../application/providers/export-providers.use-case.ts';
import { ImportProvidersUseCase } from '../../application/providers/import-providers.use-case.ts';
import { ProviderKeys } from '../../application/providers/provider-keys.ts';
import { UpdateProviderUseCase } from '../../application/providers/update-provider.use-case.ts';
import type {
  LlmModel,
  LlmModelInsert,
  LlmModelPatch,
  LlmProvider,
  LlmProviderInsert,
  LlmProviderPatch,
} from '../../domain/provider/llm-provider.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { createProviderBody, importProvidersBody, updateProviderBody } from './provider.body.ts';

const ORG_ID = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';

class MemoryProviders extends LlmProviderPort {
  readonly rows: LlmProvider[] = [];

  async list(orgId: string): Promise<LlmProvider[]> {
    return this.rows.filter((row) => row.orgId === orgId);
  }

  async findById(orgId: string, id: string): Promise<LlmProvider | undefined> {
    return this.rows.find((row) => row.orgId === orgId && row.id === id);
  }

  async findByName(orgId: string, name: string): Promise<LlmProvider | undefined> {
    return this.rows.find((row) => row.orgId === orgId && row.name === name);
  }

  async insert(rec: LlmProviderInsert): Promise<LlmProvider> {
    this.rows.push({ ...rec });
    return rec;
  }

  async update(orgId: string, id: string, patch: LlmProviderPatch): Promise<LlmProvider> {
    const row = await this.findById(orgId, id);
    if (row === undefined) {
      throw new Error(`provider ${id} not found`);
    }
    Object.assign(row, patch);
    return row;
  }

  async delete(orgId: string, id: string): Promise<void> {
    const index = this.rows.findIndex((row) => row.orgId === orgId && row.id === id);
    if (index >= 0) {
      this.rows.splice(index, 1);
    }
  }
}

class MemoryModels extends LlmModelPort {
  readonly rows: LlmModel[] = [];

  async listByProvider(_orgId: string, providerId: string): Promise<LlmModel[]> {
    return this.rows.filter((row) => row.providerId === providerId);
  }

  async findById(): Promise<LlmModel | undefined> {
    return undefined;
  }

  async findByProviderAndName(
    _orgId: string,
    providerId: string,
    name: string,
  ): Promise<LlmModel | undefined> {
    return this.rows.find((row) => row.providerId === providerId && row.name === name);
  }

  async insert(_orgId: string, rec: LlmModelInsert): Promise<LlmModel> {
    this.rows.push({ ...rec });
    return rec;
  }

  async update(_orgId: string, id: string, patch: LlmModelPatch): Promise<LlmModel> {
    const row = this.rows.find((entry) => entry.id === id);
    if (row === undefined) {
      throw new Error(`model ${id} not found`);
    }
    Object.assign(row, patch);
    return row;
  }

  async delete(): Promise<void> {}
}

class EmptySecrets extends SecretStorePort {
  async get(): Promise<string | null> {
    return null;
  }

  async set(): Promise<void> {}

  async delete(): Promise<void> {}

  async listKeys(): Promise<string[]> {
    return [];
  }
}

function providerOf(maxConcurrent: number | null): LlmProvider {
  return {
    id: 'provider-1',
    orgId: ORG_ID,
    name: 'openrouter',
    driver: 'openrouter',
    apiUrl: null,
    apiKey: null,
    headers: {},
    enabled: true,
    maxConcurrent,
    rateLimits: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function modelOf(): LlmModel {
  return {
    id: 'model-1',
    providerId: 'provider-1',
    name: 'vendor/chat',
    kind: 'chat',
    metadata: { maxConcurrent: 2 },
    createdAt: NOW,
    updatedAt: NOW,
  };
}

async function roundTrip(exported: LlmProvider): Promise<{
  parsed: number | null | undefined;
  imported: number | null;
}> {
  const keys = new ProviderKeys(new EmptySecrets());
  const sourceProviders = new MemoryProviders();
  sourceProviders.rows.push(exported);
  const sourceModels = new MemoryModels();
  sourceModels.rows.push(modelOf());
  const bundle = await new ExportProvidersUseCase(sourceProviders, sourceModels, keys).execute({
    orgId: ORG_ID,
  });

  const wire = JSON.parse(JSON.stringify(bundle)) as Record<string, unknown>;
  const body = importProvidersBody.parse(wire);
  const targetProviders = new MemoryProviders();
  const targetModels = new MemoryModels();
  await new ImportProvidersUseCase(targetProviders, targetModels, keys).execute({
    orgId: ORG_ID,
    providers: body.providers,
  });
  return {
    parsed: body.providers[0]?.maxConcurrent,
    imported: targetProviders.rows[0]?.maxConcurrent ?? null,
  };
}

describe('provider export -> import concurrency limit', () => {
  test('keeps maxConcurrent through the exported bundle and the import body', async () => {
    const result = await roundTrip(providerOf(3));
    expect(result.parsed).toBe(3);
    expect(result.imported).toBe(3);
  });

  test('maps a null limit to no limit on import', async () => {
    const result = await roundTrip(providerOf(null));
    expect(result.parsed).toBeNull();
    expect(result.imported).toBeNull();
  });

  test('REST create and update schemas accept headers and persist them', async () => {
    const keys = new ProviderKeys(new EmptySecrets());
    const providers = new MemoryProviders();
    const models = new MemoryModels();
    const created = createProviderBody.parse({
      name: 'OpenAI',
      driver: 'openai',
      headers: { 'X-Tenant': 'acme' },
    });
    await new CreateProviderUseCase(providers, models, keys).execute({
      orgId: ORG_ID,
      ...created,
      apiUrl: created.apiUrl ?? undefined,
      apiKey: created.apiKey ?? undefined,
      apiKeySecretName: created.apiKeySecretName ?? undefined,
    });
    expect(providers.rows[0]?.headers).toEqual({ 'X-Tenant': 'acme' });

    const providerId = providers.rows[0]?.id ?? '';
    const updated = updateProviderBody.parse({ headers: { 'X-Tenant': 'beta' } });
    await new UpdateProviderUseCase(providers, models, keys).execute({
      orgId: ORG_ID,
      id: providerId,
      ...updated,
    });
    expect(providers.rows[0]?.headers).toEqual({ 'X-Tenant': 'beta' });

    expect(
      createProviderBody.safeParse({
        name: 'OpenAI',
        driver: 'openai',
        headers: { '': 'blank name' },
      }).success,
    ).toBe(false);
  });

  test('maps an absent limit to no limit on import', async () => {
    const keys = new ProviderKeys(new EmptySecrets());
    const body = importProvidersBody.parse({
      version: 1,
      providers: [{ name: 'openrouter', driver: 'openrouter' }],
    });
    const targetProviders = new MemoryProviders();
    await new ImportProvidersUseCase(targetProviders, new MemoryModels(), keys).execute({
      orgId: ORG_ID,
      providers: body.providers,
    });
    expect(targetProviders.rows[0]?.maxConcurrent).toBeNull();
  });
});
