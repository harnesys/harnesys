import { Injectable } from '@harnesys/brix';
import { type Kysely, type SqlBool, sql, type Transaction } from 'kysely';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import {
  decideMaterializationRevision,
  type MaterializationProjectionRecord,
  type MaterializationRecord,
  type MaterializationRevisionDecision,
  SourceMaterializationPort,
  type UpsertMaterializationInput,
  type UpsertMaterializationProjectionInput,
} from '../../domain/source/source-materialization.port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import {
  mapMaterializationRow,
  mapProjectionRow,
} from '../org-sqlite/source-materialization-rows.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

@Injectable()
export class SourceMaterializationAdapter extends SourceMaterializationPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async find(
    orgId: string,
    sourceId: string,
    hostId: string,
  ): Promise<MaterializationRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.reader(orgId, session)
      .selectFrom('source_materializations')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('source_id', '=', sourceId)
      .where('host_id', '=', hostId)
      .executeTakeFirst();
    return row ? mapMaterializationRow(row) : null;
  }

  async listForSource(orgId: string, sourceId: string): Promise<MaterializationRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.reader(orgId, session)
      .selectFrom('source_materializations')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('source_id', '=', sourceId)
      .execute();
    return rows.map(mapMaterializationRow);
  }

  async listForHost(orgId: string, hostId: string): Promise<MaterializationRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.reader(orgId, session)
      .selectFrom('source_materializations')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('host_id', '=', hostId)
      .execute();
    return rows.map(mapMaterializationRow);
  }

  async findByOperationId(
    orgId: string,
    hostId: string,
    operationId: string,
  ): Promise<MaterializationRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.reader(orgId, session)
      .selectFrom('source_materializations')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('host_id', '=', hostId)
      .where('operation_id', '=', operationId)
      .executeTakeFirst();
    return row ? mapMaterializationRow(row) : null;
  }

  async upsert(input: UpsertMaterializationInput): Promise<void> {
    await orgTransactions().runInTransaction(
      input.orgId,
      async () => {
        await this.provider.openOrg(input.orgId);
        const conflictPaths =
          input.lastConflictPaths === undefined
            ? undefined
            : JSON.stringify(input.lastConflictPaths);
        const refreshRequired =
          input.refreshRequired === undefined ? undefined : Number(input.refreshRequired);
        await writeExecutorFor(input.orgId)
          .insertInto('source_materializations')
          .values({
            org_id: input.orgId,
            source_id: input.sourceId,
            host_id: input.hostId,
            origin: input.origin,
            local_path: input.localPath ?? null,
            path_key: input.pathKey,
            layout_version: input.layoutVersion,
            operation_id: input.operationId,
            state: input.state,
            last_error: input.lastError ?? null,
            revision: input.revision,
            updated_at: input.updatedAt,
            ...(conflictPaths === undefined ? {} : { last_conflict_paths: conflictPaths }),
            ...(refreshRequired === undefined ? {} : { refresh_required: refreshRequired }),
          })
          .onConflict((conflict) =>
            conflict
              .columns(['org_id', 'source_id', 'host_id'])
              .doUpdateSet({
                origin: input.origin,
                local_path: input.localPath ?? null,
                path_key: input.pathKey,
                layout_version: input.layoutVersion,
                operation_id: input.operationId,
                state: input.state,
                last_error: input.lastError ?? null,
                revision: input.revision,
                updated_at: input.updatedAt,
                ...(conflictPaths === undefined
                  ? { last_conflict_paths: sql`source_materializations.last_conflict_paths` }
                  : { last_conflict_paths: conflictPaths }),
                ...(refreshRequired === undefined
                  ? { refresh_required: sql`source_materializations.refresh_required` }
                  : { refresh_required: refreshRequired }),
              })
              .where(sql<SqlBool>`excluded.revision >= source_materializations.revision`),
          )
          .execute();
      },
      'source materialization upsert',
    );
  }

  async removeForSource(orgId: string, sourceId: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        await executor
          .deleteFrom('source_materialization_projections')
          .where('org_id', '=', orgId)
          .where('source_id', '=', sourceId)
          .execute();
        await executor
          .deleteFrom('source_materializations')
          .where('org_id', '=', orgId)
          .where('source_id', '=', sourceId)
          .execute();
      },
      'source materialization remove',
    );
  }

  async findProjection(
    orgId: string,
    sourceId: string,
    hostId: string,
  ): Promise<MaterializationProjectionRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.reader(orgId, session)
      .selectFrom('source_materialization_projections')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('source_id', '=', sourceId)
      .where('host_id', '=', hostId)
      .executeTakeFirst();
    return row ? mapProjectionRow(row) : null;
  }

  async listProjectionsForSource(
    orgId: string,
    sourceId: string,
  ): Promise<MaterializationProjectionRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.reader(orgId, session)
      .selectFrom('source_materialization_projections')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('source_id', '=', sourceId)
      .execute();
    return rows.map(mapProjectionRow);
  }

  async listProjectionsForHost(
    orgId: string,
    hostId: string,
  ): Promise<MaterializationProjectionRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.reader(orgId, session)
      .selectFrom('source_materialization_projections')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('host_id', '=', hostId)
      .execute();
    return rows.map(mapProjectionRow);
  }

  async upsertProjection(
    input: UpsertMaterializationProjectionInput,
  ): Promise<MaterializationRevisionDecision> {
    return await orgTransactions().runInTransaction(
      input.orgId,
      async () => {
        await this.provider.openOrg(input.orgId);
        const executor = writeExecutorFor(input.orgId);
        const conflictPaths = JSON.stringify(input.lastConflictPaths);
        const refreshRequired = input.refreshRequired ? 1 : 0;
        const applied = await executor
          .insertInto('source_materialization_projections')
          .values({
            org_id: input.orgId,
            source_id: input.sourceId,
            host_id: input.hostId,
            state: input.state,
            local_path: input.localPath ?? null,
            path_key: input.pathKey ?? null,
            layout_version: input.layoutVersion ?? 1,
            operation_id: input.operationId ?? null,
            revision: input.revision,
            last_confirmed_at: input.lastConfirmedAt,
            last_error_code: input.lastErrorCode,
            last_conflict_paths: conflictPaths,
            refresh_required: refreshRequired,
          })
          .onConflict((conflict) =>
            conflict
              .columns(['org_id', 'source_id', 'host_id'])
              .doUpdateSet(projectionConflictSet(input, conflictPaths, refreshRequired))
              .where(sql<SqlBool>`excluded.revision > source_materialization_projections.revision`),
          )
          .returning('revision')
          .executeTakeFirst();
        if (applied !== undefined) {
          return 'applied';
        }
        const current = await executor
          .selectFrom('source_materialization_projections')
          .select('revision')
          .where('org_id', '=', input.orgId)
          .where('source_id', '=', input.sourceId)
          .where('host_id', '=', input.hostId)
          .executeTakeFirst();
        return decideMaterializationRevision(current?.revision ?? null, input.revision);
      },
      'source materialization projection upsert',
    );
  }

  private reader(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }
}

function projectionConflictSet(
  input: UpsertMaterializationProjectionInput,
  conflictPaths: string,
  refreshRequired: number,
) {
  const keepLocalPath = input.localPath === undefined;
  const keepPathKey = input.pathKey === undefined;
  const keepLayoutVersion = input.layoutVersion === undefined;
  const keepOperationId = input.operationId === undefined || input.operationId === null;
  return {
    state: input.state,
    ...(keepLocalPath
      ? { local_path: sql<string | null>`source_materialization_projections.local_path` }
      : { local_path: input.localPath ?? null }),
    ...(keepPathKey
      ? { path_key: sql<string | null>`source_materialization_projections.path_key` }
      : { path_key: input.pathKey ?? null }),
    ...(keepLayoutVersion
      ? { layout_version: sql<number>`source_materialization_projections.layout_version` }
      : { layout_version: input.layoutVersion ?? 1 }),
    ...(keepOperationId
      ? { operation_id: sql<string | null>`source_materialization_projections.operation_id` }
      : { operation_id: input.operationId ?? null }),
    revision: input.revision,
    last_confirmed_at: input.lastConfirmedAt,
    last_error_code: input.lastErrorCode,
    last_conflict_paths: conflictPaths,
    refresh_required: refreshRequired,
  };
}
