import type { Logger } from '@harnesys/brix';
import type { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { resolveProviderApiKey } from '../../domain/secret/provider-api-key.ts';
import type { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import type { ModelCallEntry } from '../../domain/usage/model-call-ledger.port.ts';
import type { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { recordModelCall } from '../usage/record-model-call.ts';

export function buildEmbeddingsDeps(input: {
  providers: LlmProviderPort;
  models: LlmModelPort;
  secrets: SecretStorePort;
  persistence: PersistenceProvider;
  logger: Logger;
  orgId: string;
  modelRef?: { provider: string; model: string };
}) {
  return {
    providers: input.providers,
    models: input.models,
    orgId: input.orgId,
    record: (entry: ModelCallEntry) =>
      recordModelCall({ provider: input.persistence, logger: input.logger }, input.orgId, entry),
    purpose: 'knowledge.embed' as const,
    modelRef: input.modelRef,
    resolveApiKey: (provider: { id: string; apiKey: string | null }) =>
      resolveProviderApiKey(input.secrets, input.orgId, provider.id, provider.apiKey),
  };
}
