import { modelRefsOfGraph, type SecretResolver, type SecretResolveScope } from 'harnesys';
import { agentGraphOfConfig } from '../../application/agents/agent-graph.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import {
  LEGACY_PROVIDER_SECRET_PREFIX,
  legacyProviderSecretKey,
  parseVaultRef,
  vaultStorageKey,
} from '../../domain/secret/vault-keys.ts';

export function createSecretResolver(deps: {
  orgId: string;
  agent: AgentRecord;
  secrets: SecretStorePort;
  providers: LlmProviderPort;
}): SecretResolver {
  let allowedNames: Promise<Set<string>> | undefined;
  const allowedOf = (): Promise<Set<string>> => {
    allowedNames ??= providerApiKeySecretNames(deps.orgId, deps.agent, deps.providers).then(
      (names) => new Set([...deps.agent.secretNames, ...names]),
    );
    return allowedNames;
  };

  return {
    async resolve(names: string[], _scope: SecretResolveScope): Promise<Record<string, string>> {
      const allowed = await allowedOf();
      const out: Record<string, string> = {};
      for (const name of names) {
        if (!allowed.has(name)) {
          continue;
        }
        const storageKey = name.startsWith(LEGACY_PROVIDER_SECRET_PREFIX)
          ? name
          : vaultStorageKey('secret', name);
        const value = await deps.secrets.get(deps.orgId, storageKey);
        if (value != null && value !== '') {
          out[name] = value;
        }
      }
      return out;
    },
  };
}

export async function providerApiKeySecretNames(
  orgId: string,
  agent: AgentRecord,
  providers: LlmProviderPort,
): Promise<string[]> {
  const names = new Set<string>();
  for (const ref of modelRefsOfGraph(agentGraphOfConfig(agent.config))) {
    const provider = await providers.findByName(orgId, ref.provider);
    if (provider === undefined) {
      continue;
    }
    const secret = parseVaultRef(provider.apiKey ?? '');
    if (secret?.kind === 'secret') {
      names.add(secret.name);
    } else if (provider.apiKey?.startsWith(LEGACY_PROVIDER_SECRET_PREFIX)) {
      names.add(provider.apiKey);
    } else {
      names.add(legacyProviderSecretKey(provider.id));
    }
  }
  return [...names];
}
