import type { ModelsPort } from 'harnesys';
import { findDecisionModelCoords } from '../../application/use-cases/memory/promote-triage.ts';
import { createOrgModelsPort } from '../../domain/provider/org-models.ts';
import { decisionModelIdOf } from '../memory/org-memory-settings.store.ts';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import type { OrgRuntimeDeps } from './org-runtime.types.ts';

export function createOrgRuntimeModelsPort(deps: OrgRuntimeDeps, db: OrgSqliteDb): ModelsPort {
  return createOrgModelsPort(deps.orgId, deps.providers, deps.models, deps.secrets, () =>
    findDecisionModelCoords({
      orgId: deps.orgId,
      providers: deps.providers,
      models: deps.models,
      decisionModelId: decisionModelIdOf(db, deps.orgId),
    }),
  );
}
