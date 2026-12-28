import type { UsagePurpose } from '@harnesys/contracts';
import { embedMany } from 'ai';
import {
  buildEmbeddingModel,
  composeTimeoutSignal,
  type Driver,
  getExternalTimeouts,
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
import { measuredCall } from '../usage/measured-call.ts';
import type { ModelCallRecorder } from '../usage/model-call-ledger.port.ts';
import { KnowledgeValidationException } from './knowledge.error.ts';

export interface EmbeddingModelRef {
  provider: string;
  model: string;
}

export interface EmbeddingsPort {
  available(): Promise<boolean>;
  resolvedModel?(): Promise<EmbeddingModelRef | undefined>;
  configuredModelRef(): EmbeddingModelRef | undefined;
  embed(
    texts: string[],
    options?: {
      signal?: AbortSignal;
      timeoutMs?: number;
    },
  ): Promise<number[][]>;
}

export interface StudioEmbeddingsDeps {
  providers: LlmProviderPort;
  models: LlmModelPort;
  orgId: string;
  record: ModelCallRecorder;
  purpose: UsagePurpose;
  modelRef?: EmbeddingModelRef;
  modelRefProvider?: () => Promise<EmbeddingModelRef | undefined>;
  resolveApiKey?: (provider: LlmProvider) => Promise<string | undefined>;
  timeoutMs?: number;
}

export class StudioEmbeddings implements EmbeddingsPort {
  private modelRef: EmbeddingModelRef | undefined;

  constructor(private readonly deps: StudioEmbeddingsDeps) {
    this.modelRef = deps.modelRef;
  }

  setModelRef(modelRef: EmbeddingModelRef | undefined): void {
    this.modelRef = modelRef;
  }

  async available(): Promise<boolean> {
    return (await findEmbedProvider(this.deps, this.modelRef)) !== undefined;
  }

  async resolvedModel(): Promise<EmbeddingModelRef | undefined> {
    const found = await findEmbedProvider(this.deps, this.modelRef);
    if (!found) {
      return undefined;
    }
    return { provider: found.provider.name, model: found.model.name };
  }

  configuredModelRef(): EmbeddingModelRef | undefined {
    return this.modelRef;
  }

  async embed(
    texts: string[],
    options?: {
      signal?: AbortSignal;
      timeoutMs?: number;
    },
  ): Promise<number[][]> {
    if (texts.length === 0) {
      return [];
    }
    const found = await findEmbedProvider(this.deps, this.modelRef);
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
      model: { id: found.model.id, name: found.model.name, kind: found.model.kind as ModelKind },
    };
    const timeoutMs =
      options?.timeoutMs ?? this.deps.timeoutMs ?? getExternalTimeouts().embeddingsMs;
    const abortSignal = composeTimeoutSignal(options?.signal, timeoutMs);
    try {
      const result = await measuredCall(
        this.deps.record,
        {
          kind: 'embed',
          purpose: this.deps.purpose,
          model: binding.model.name,
          modelId: binding.model.id ?? null,
        },
        () =>
          embedMany({
            model: buildEmbeddingModel(binding) as never,
            values: texts,
            abortSignal,
          }),
        (out) => ({ inputTokens: out.usage?.tokens ?? 0 }),
      );
      return result.embeddings;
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

async function findEmbedProvider(
  deps: StudioEmbeddingsDeps,
  modelRef: EmbeddingModelRef | undefined,
): Promise<{ provider: LlmProvider; model: LlmModel } | undefined> {
  const resolvedRef = modelRef ?? (await deps.modelRefProvider?.());
  if (resolvedRef) {
    const provider = await deps.providers.findByName(deps.orgId, resolvedRef.provider);
    if (!provider?.enabled || !isDriver(provider.driver)) {
      return undefined;
    }
    const model = await deps.models.findByProviderAndName(
      deps.orgId,
      provider.id,
      resolvedRef.model,
    );
    if (model?.kind !== 'embed') {
      return undefined;
    }
    return { provider, model };
  }
  for (const provider of await deps.providers.list(deps.orgId)) {
    if (!provider.enabled || !isDriver(provider.driver)) {
      continue;
    }
    const embedModel = (await deps.models.listByProvider(deps.orgId, provider.id)).find(
      (m) => m.kind === 'embed',
    );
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
