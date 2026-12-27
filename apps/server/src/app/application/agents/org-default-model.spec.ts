import { describe, expect, test } from 'bun:test';
import type { OrgSettings, OrgSettingsPatch } from '@harnesys/contracts';
import {
  type LlmModel,
  LlmModelPort,
  type LlmProvider,
  LlmProviderPort,
} from '../../domain/provider/llm-provider.port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { resolveOrgDefaultModelRef } from './org-default-model.ts';

class SettingsStub extends OrgSettingsPort {
  constructor(private readonly defaultModelId: string) {
    super();
  }
  get(): OrgSettings {
    throw new Error('not used');
  }
  async load(): Promise<OrgSettings> {
    return { defaultModelId: this.defaultModelId } as OrgSettings;
  }
  async set(_orgId: string, _patch: OrgSettingsPatch): Promise<OrgSettings> {
    throw new Error('not used');
  }
  evict(): void {}
}

class ModelsStub extends LlmModelPort {
  constructor(private readonly model: LlmModel | undefined) {
    super();
  }
  async listByProvider(): Promise<LlmModel[]> {
    return [];
  }
  async findById(): Promise<LlmModel | undefined> {
    return this.model;
  }
  async findByProviderAndName(): Promise<LlmModel | undefined> {
    return undefined;
  }
  async insert(): Promise<LlmModel> {
    throw new Error('not used');
  }
  async update(): Promise<LlmModel> {
    throw new Error('not used');
  }
  async delete(): Promise<void> {}
}

class ProvidersStub extends LlmProviderPort {
  constructor(private readonly provider: LlmProvider | undefined) {
    super();
  }
  async list(): Promise<LlmProvider[]> {
    return [];
  }
  async findById(): Promise<LlmProvider | undefined> {
    return this.provider;
  }
  async findByName(): Promise<LlmProvider | undefined> {
    return undefined;
  }
  async insert(): Promise<LlmProvider> {
    throw new Error('not used');
  }
  async update(): Promise<LlmProvider> {
    throw new Error('not used');
  }
  async delete(): Promise<void> {}
}

function deps(input: {
  defaultModelId?: string;
  model?: LlmModel | undefined;
  provider?: LlmProvider | undefined;
}) {
  return {
    orgId: 'org-1',
    settings: new SettingsStub(input.defaultModelId ?? ''),
    models: new ModelsStub(input.model),
    providers: new ProvidersStub(input.provider),
  };
}

const MODEL: LlmModel = {
  id: 'model-1',
  providerId: 'provider-1',
  name: 'gpt-4.1',
  kind: 'chat',
  metadata: {},
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const PROVIDER: LlmProvider = {
  id: 'provider-1',
  orgId: 'org-1',
  name: 'OpenAI',
  driver: 'openai',
  apiUrl: null,
  apiKey: null,
  headers: {},
  enabled: false,
  maxConcurrent: null,
  rateLimits: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('resolveOrgDefaultModelRef errors point at the Providers settings page', () => {
  test('unset default model names Settings → Integrations → Providers', async () => {
    await expect(resolveOrgDefaultModelRef(deps({}))).rejects.toThrow(
      'Set a default model in Settings → Integrations → Providers before creating agents or graph nodes',
    );
  });

  test('disabled provider names Settings → Integrations → Providers', async () => {
    await expect(
      resolveOrgDefaultModelRef(
        deps({
          defaultModelId: 'model-1',
          model: MODEL,
          provider: PROVIDER,
        }),
      ),
    ).rejects.toThrow('pick another default model in Settings → Integrations → Providers');
  });
});
