import { type AgentModelRef, isDriver } from 'harnesys';
import type { LlmModel, LlmProvider } from '../../domain/provider/llm-provider.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';

export interface CatalogModelLookup {
  model: LlmModel;
  provider: LlmProvider | undefined;
}

export interface CatalogCoords {
  provider: string;
  model: string;
  modelId: string;
}

export class ModelCatalog {
  private providerRows: LlmProvider[] = [];
  private readonly providersById = new Map<string, LlmProvider>();
  private readonly providersByName = new Map<string, LlmProvider>();
  private readonly modelsByProvider = new Map<string, LlmModel[]>();
  private readonly modelsById = new Map<string, LlmModel>();

  constructor(
    private readonly orgId: string,
    private readonly providers: LlmProviderPort,
    private readonly models: LlmModelPort,
  ) {}

  static async load(
    orgId: string,
    providers: LlmProviderPort,
    models: LlmModelPort,
  ): Promise<ModelCatalog> {
    const catalog = new ModelCatalog(orgId, providers, models);
    await catalog.refresh();
    return catalog;
  }

  async refresh(): Promise<void> {
    const providerRows = await this.providers.list(this.orgId);
    const modelRows = await Promise.all(
      providerRows.map((provider) => this.models.listByProvider(this.orgId, provider.id)),
    );
    const providersById = new Map<string, LlmProvider>();
    const providersByName = new Map<string, LlmProvider>();
    const modelsByProvider = new Map<string, LlmModel[]>();
    const modelsById = new Map<string, LlmModel>();
    providerRows.forEach((provider, index) => {
      providersById.set(provider.id, provider);
      providersByName.set(provider.name, provider);
      const models = modelRows[index] ?? [];
      modelsByProvider.set(provider.id, models);
      for (const model of models) {
        modelsById.set(model.id, model);
      }
    });
    this.providerRows = providerRows;
    replaceMap(this.providersById, providersById);
    replaceMap(this.providersByName, providersByName);
    replaceMap(this.modelsByProvider, modelsByProvider);
    replaceMap(this.modelsById, modelsById);
  }

  listProviders(): LlmProvider[] {
    return this.providerRows;
  }

  providerById(id: string): LlmProvider | undefined {
    return this.providersById.get(id);
  }

  providerByName(name: string): LlmProvider | undefined {
    return this.providersByName.get(name);
  }

  modelsOf(providerId: string): LlmModel[] {
    return this.modelsByProvider.get(providerId) ?? [];
  }

  modelById(id: string): LlmModel | undefined {
    return this.modelsById.get(id);
  }

  modelOf(providerId: string, name: string): LlmModel | undefined {
    return this.modelsOf(providerId).find((model) => model.name === name);
  }

  lookup(modelId: string | null | undefined): CatalogModelLookup | undefined {
    if (!modelId) {
      return undefined;
    }
    const model = this.modelsById.get(modelId);
    if (!model) {
      return undefined;
    }
    return { model, provider: this.providersById.get(model.providerId) };
  }

  coordsOf(modelId: string | null | undefined): CatalogCoords | undefined {
    const lookup = this.lookup(modelId);
    if (!lookup?.provider) {
      return undefined;
    }
    return {
      provider: lookup.provider.name,
      model: lookup.model.name,
      modelId: lookup.model.id,
    };
  }

  coordsOfRef(ref: AgentModelRef | undefined): CatalogCoords | undefined {
    if (ref === undefined) {
      return undefined;
    }
    const provider = this.providersByName.get(ref.provider);
    if (provider === undefined) {
      return undefined;
    }
    const model = this.modelOf(provider.id, ref.model);
    if (model === undefined) {
      return undefined;
    }
    return { provider: provider.name, model: model.name, modelId: model.id };
  }

  decisionCoords(decisionModelId?: string): { provider: string; model: string } | undefined {
    if (decisionModelId) {
      const pinned = this.coordsOf(decisionModelId);
      if (pinned) {
        const model = this.modelById(pinned.modelId);
        if (model?.kind === 'decision') {
          return { provider: pinned.provider, model: pinned.model };
        }
      }
    }
    for (const provider of this.providerRows) {
      if (!provider.enabled || !isDriver(provider.driver)) {
        continue;
      }
      const model = this.modelsOf(provider.id).find((entry) => entry.kind === 'decision');
      if (model) {
        return { provider: provider.name, model: model.name };
      }
    }
    return undefined;
  }
}

function replaceMap<K, V>(target: Map<K, V>, source: Map<K, V>): void {
  target.clear();
  for (const [key, value] of source) {
    target.set(key, value);
  }
}
