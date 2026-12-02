import type { ModelsPort } from 'harnesys';
import { createOrgModelsPort } from '../../domain/provider/org-models.ts';
import { decisionModelIdOf } from '../memory/org-memory-settings.store.ts';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import type { OrgRuntimeDeps } from './org-runtime.types.ts';

export function createOrgRuntimeModelsPort(
  deps: OrgRuntimeDeps,
  db: OrgSqliteDb | undefined,
): ModelsPort {
  return createOrgModelsPort(
    deps.orgId,
    deps.providers,
    deps.models,
    deps.secrets,
    db === undefined
      ? undefined
      : () => deps.catalog.decisionCoords(decisionModelIdOf(db, deps.orgId)),
  );
}
