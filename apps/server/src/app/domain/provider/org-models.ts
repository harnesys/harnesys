import {
  isDriver,
  isModelKind,
  type ModelBinding,
  ModelLookupError,
  type ModelRecord,
  type ModelsPort,
} from 'harnesys';
import { SecretStorePort } from '../secret/secret-store.port.ts';
import { legacyProviderSecretKey, parseVaultRef, vaultStorageKey } from '../secret/vault-keys.ts';
import { type LlmModel, LlmModelPort, LlmProviderPort } from './llm-provider.port.ts';

function modelRecordOf(model: LlmModel): ModelRecord {
  const metadata =
    typeof model.metadata === 'object' && model.metadata !== null ? model.metadata : {};
  return {
    ...metadata,
    id: model.id,
    name: model.name,
    kind: isModelKind(model.kind) ? model.kind : 'chat',
  } as ModelRecord;
}

export function createOrgModelsPort(
  orgId: string,
  providers: LlmProviderPort,
  models: LlmModelPort,
  secrets: SecretStorePort,
  decisionCoords?: () =>
    | { provider: string; model: string }
    | undefined
    | Promise<{ provider: string; model: string } | undefined>,
): ModelsPort {
  return {
    ...(decisionCoords === undefined ? {} : { decisionModel: decisionCoords }),
    get: async (providerName: string, modelName: string): Promise<ModelBinding> => {
      const provider = await providers.findByName(orgId, providerName);
      if (!provider) {
        return Promise.reject(new ModelLookupError(`provider ${providerName} not found`));
      }
      if (!provider.enabled) {
        return Promise.reject(new ModelLookupError(`provider ${providerName} is disabled`));
      }
      if (!isDriver(provider.driver)) {
        return Promise.reject(new ModelLookupError(`unknown driver ${provider.driver}`));
      }
      const model = await models.findByProviderAndName(orgId, provider.id, modelName);
      if (!model) {
        return Promise.reject(
          new ModelLookupError(`model ${modelName} not found in provider ${providerName}`),
        );
      }
      const record = modelRecordOf(model);
      const apiKey = await resolveProviderApiKey(secrets, orgId, provider.id, provider.apiKey);
      return {
        name: provider.name,
        driver: provider.driver,
        apiUrl: provider.apiUrl ?? undefined,
        headers: provider.headers,
        apiKey,
        enabled: provider.enabled,
        maxConcurrent: provider.maxConcurrent ?? undefined,
        rateLimits: provider.rateLimits ?? undefined,
        model: { ...record, name: record.name },
      };
    },
  };
}

async function resolveProviderApiKey(
  secrets: SecretStorePort,
  orgId: string,
  providerId: string,
  apiKeyColumn: string | null,
): Promise<string | undefined> {
  const ref = parseVaultRef(apiKeyColumn ?? '');
  if (ref?.kind === 'secret') {
    const value = await secrets.get(orgId, vaultStorageKey('secret', ref.name));
    if (value != null && value !== '') {
      return value;
    }
    return undefined;
  }
  const legacy = await secrets.get(orgId, legacyProviderSecretKey(providerId));
  if (legacy != null && legacy !== '') {
    return legacy;
  }
  if (apiKeyColumn && !parseVaultRef(apiKeyColumn)) {
    return apiKeyColumn;
  }
  return undefined;
}
