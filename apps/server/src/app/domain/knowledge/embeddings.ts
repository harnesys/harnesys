import { embedMany } from 'ai';
import {
  buildEmbeddingModel,
  type Driver,
  isDriver,
  type ModelBinding,
  type ModelKind,
} from 'harnesys';
import { EMBEDDING_ERROR_PREVIEW_CHARS } from '../../../const.ts';
import type {
  LlmModel,
  LlmModelPort,
  LlmProvider,
  LlmProviderPort,
} from '../provider/llm-provider.port.ts';
import { parseVaultRef } from '../secret/vault-keys.ts';
import { KnowledgeValidationException } from './knowledge.error.ts';

export interface EmbeddingModelRef {
  provider: string;
  model: string;
}

export interface EmbeddingsPort {
  available(): boolean;
  resolvedModel?(): EmbeddingModelRef | undefined;
  embed(
    texts: string[],
    options?: {
      signal?: AbortSignal;
    },
  ): Promise<number[][]>;
}

export interface StudioEmbeddingsDeps {
  providers: LlmProviderPort;
  models: LlmModelPort;
  orgId: string;
  modelRef?: EmbeddingModelRef;
  resolveApiKey?: (provider: LlmProvider) => Promise<string | undefined>;
}

export class StudioEmbeddings implements EmbeddingsPort {
  private modelRef: EmbeddingModelRef | undefined;

  constructor(private readonly deps: StudioEmbeddingsDeps) {
    this.modelRef = deps.modelRef;
  }

  setModelRef(modelRef: EmbeddingModelRef | undefined): void {
    this.modelRef = modelRef;
  }

  available(): boolean {
    return findEmbedProvider(this.deps, this.modelRef) !== undefined;
  }

  resolvedModel(): EmbeddingModelRef | undefined {
    const found = findEmbedProvider(this.deps, this.modelRef);
    if (!found) {
      return undefined;
    }
    return { provider: found.provider.name, model: found.model.name };
  }

  async embed(
    texts: string[],
    options?: {
      signal?: AbortSignal;
    },
  ): Promise<number[][]> {
    if (texts.length === 0) {
      return [];
    }
    const found = findEmbedProvider(this.deps, this.modelRef);
    if (!found) {
      throw new KnowledgeValidationException(
        'vector memory requires an embeddings model; add a model with kind "embed" or set embedding model ref',
      );
    }
    const apiKey = await resolveProviderApiKey(this.deps, found.provider);
    const binding: ModelBinding = {
      name: found.provider.name,
      driver: found.provider.driver as Driver,
      apiUrl: found.provider.apiUrl ?? undefined,
      headers: found.provider.headers,
      ...(apiKey === null ? {} : { apiKey }),
      enabled: found.provider.enabled,
      model: { name: found.model.name, kind: found.model.kind as ModelKind },
    };
    try {
      const { embeddings } = await embedMany({
        model: buildEmbeddingModel(binding) as never,
        values: texts,
        abortSignal: options?.signal,
      });
      return embeddings;
    } catch (error) {
      if (error instanceof KnowledgeValidationException) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      throw new KnowledgeValidationException(
        `embeddings request failed: ${message.slice(0, EMBEDDING_ERROR_PREVIEW_CHARS)}`,
      );
    }
  }
}

function findEmbedProvider(
  deps: StudioEmbeddingsDeps,
  modelRef: EmbeddingModelRef | undefined,
): { provider: LlmProvider; model: LlmModel } | undefined {
  if (modelRef) {
    const provider = deps.providers.findByName(deps.orgId, modelRef.provider);
    if (!provider?.enabled || !isDriver(provider.driver)) {
      return undefined;
    }
    const model = deps.models.findByProviderAndName(deps.orgId, provider.id, modelRef.model);
    if (model?.kind !== 'embed') {
      return undefined;
    }
    return { provider, model };
  }
  for (const provider of deps.providers.list(deps.orgId)) {
    if (!provider.enabled || !isDriver(provider.driver)) {
      continue;
    }
    const embedModel = deps.models
      .listByProvider(deps.orgId, provider.id)
      .find((m) => m.kind === 'embed');
    if (!embedModel) {
      continue;
    }
    return { provider, model: embedModel };
  }
  return undefined;
}

async function resolveProviderApiKey(
  deps: StudioEmbeddingsDeps,
  provider: LlmProvider,
): Promise<string | null> {
  if (deps.resolveApiKey) {
    return (await deps.resolveApiKey(provider)) ?? null;
  }
  const raw = provider.apiKey;
  if (!raw) {
    return null;
  }
  if (parseVaultRef(raw)) {
    return null;
  }
  return raw;
}
