import type { AutoModePort } from 'harnesys';
import type { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { createAutoModePort } from './auto-mode-classifier.ts';
import type { OrgRuntimeDeps } from './org-runtime.types.ts';

export function targetAutoMode(
  deps: OrgRuntimeDeps,
  secrets: SecretStorePort | undefined = deps.secrets,
): { autoMode?: AutoModePort } {
  if (secrets === undefined) {
    return {};
  }
  const modelGate = deps.modelGateFactory?.forOrg(deps.orgId);
  return {
    autoMode: createAutoModePort({
      orgId: deps.orgId,
      settings: deps.orgSettings,
      agents: deps.agents,
      providers: deps.providers,
      models: deps.models,
      secrets,
      persistence: deps.persistence,
      logger: deps.logger,
      ...(modelGate === undefined ? {} : { modelGate }),
    }),
  };
}
