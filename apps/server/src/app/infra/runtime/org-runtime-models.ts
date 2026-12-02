import type { ModelsPort } from 'harnesys';
import { createOrgModelsPort } from '../../domain/provider/org-models.ts';
import { OrgMemorySettingsStore } from '../memory/org-memory-settings.store.ts';
import type { OrgRuntimeDeps } from './org-runtime.types.ts';

export function createOrgRuntimeModelsPort(deps: OrgRuntimeDeps): ModelsPort {
  const settings = new OrgMemorySettingsStore(deps.persistence);
  return createOrgModelsPort(deps.orgId, deps.providers, deps.models, deps.secrets, async () =>
    deps.catalog.decisionCoords(await settings.decisionModelId(deps.orgId)),
  );
}
