import { randomUUID } from 'node:crypto';
import { siblingRefreshFlag } from '../../domain/source/cloud-materialization-state.ts';
import { MaterializationEventsPort } from '../../domain/source/materialization-events.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { sourcePathKey } from '../../domain/source/source-path.ts';

export async function markSiblingCloudCopiesRefreshRequired(input: {
  materializations: SourceMaterializationPort;
  materializationEvents: MaterializationEventsPort;
  orgId: string;
  sourceId: string;
  syncedHostId: string;
}): Promise<void> {
  const now = new Date().toISOString();
  for (const projection of await input.materializations.listProjectionsForSource(
    input.orgId,
    input.sourceId,
  )) {
    if (!siblingRefreshFlag(projection.hostId, input.syncedHostId)) {
      continue;
    }
    if (projection.state !== 'ready') {
      continue;
    }
    await input.materializations.upsertProjection({
      ...projection,
      revision: projection.revision + 1,
      lastConfirmedAt: now,
      refreshRequired: true,
    });
    input.materializationEvents.emit({
      orgId: input.orgId,
      sourceId: input.sourceId,
      hostId: projection.hostId,
    });
  }
  for (const local of await input.materializations.listForSource(input.orgId, input.sourceId)) {
    if (!siblingRefreshFlag(local.hostId, input.syncedHostId)) {
      continue;
    }
    if (local.state !== 'ready' || local.layoutVersion < 2 || !local.localPath) {
      continue;
    }
    await input.materializations.upsert({
      orgId: local.orgId,
      sourceId: local.sourceId,
      hostId: local.hostId,
      origin: local.origin,
      localPath: local.localPath,
      pathKey: local.pathKey ?? sourcePathKey(local.localPath),
      layoutVersion: 2,
      operationId: local.operationId ?? randomUUID(),
      state: local.state,
      lastError: local.lastError,
      revision: local.revision + 1,
      updatedAt: now,
      lastConflictPaths: local.lastConflictPaths,
      refreshRequired: true,
    });
  }
}
