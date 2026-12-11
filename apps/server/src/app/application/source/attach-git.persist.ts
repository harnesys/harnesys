import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import type { SourceRecord, SourceRegistryPort } from '../../domain/source/source-registry.port.ts';

export async function insertAttachRows(params: {
  sources: SourceRegistryPort;
  materializations: SourceMaterializationPort;
  transactions: OrgTransactionPort;
  record: SourceRecord;
  hostId: string;
  target: string;
  pathKey: string;
  operationId: string;
  now: string;
}): Promise<void> {
  await params.transactions.runInTransaction(params.record.orgId, async () => {
    await params.sources.insert(params.record);
    await params.materializations.upsert({
      orgId: params.record.orgId,
      sourceId: params.record.id,
      hostId: params.hostId,
      origin: 'managed',
      localPath: params.target,
      pathKey: params.pathKey,
      layoutVersion: 2,
      operationId: params.operationId,
      state: 'materializing',
      revision: 1,
      updatedAt: params.now,
    });
    await params.materializations.upsertProjection({
      orgId: params.record.orgId,
      sourceId: params.record.id,
      hostId: params.hostId,
      state: 'materializing',
      localPath: params.target,
      pathKey: params.pathKey,
      layoutVersion: 2,
      operationId: params.operationId,
      revision: 1,
      lastConfirmedAt: params.now,
      lastErrorCode: null,
      lastConflictPaths: [],
      refreshRequired: false,
    });
  });
}
