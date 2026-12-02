import type { EmbeddingModelRef } from '../../domain/knowledge/embeddings.ts';
import type { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import type { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { OrgMemorySettingsStore } from './org-memory-settings.store.ts';

export async function pinnedEmbeddingRefOf(
  provider: PersistenceProvider,
  orgId: string,
  providers: LlmProviderPort,
  models: LlmModelPort,
): Promise<EmbeddingModelRef | undefined> {
  const modelId = await new OrgMemorySettingsStore(provider).embedModelId(orgId);
  if (!modelId) {
    return undefined;
  }
  const model = await models.findById(orgId, modelId);
  const record = model ? await providers.findById(orgId, model.providerId) : undefined;
  return model && record ? { provider: record.name, model: model.name } : undefined;
}
