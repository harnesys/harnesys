import { Injectable } from '@harnesys/brix';
import type { MaterializationOrigin, MaterializationState } from '@harnesys/contracts';
import { MaterializationOriginSchema, MaterializationStateSchema } from '@harnesys/contracts';
import { type Kysely, type SqlBool, sql, type Transaction } from 'kysely';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import {
  decideMaterializationRevision,
  type MaterializationProjectionRecord,
  type MaterializationRecord,
  type MaterializationRevisionDecision,
  SourceMaterializationPort,
  type UpsertMaterializationInput,
} from '../../domain/source/source-materialization.port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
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
    return row ? mapMaterialization(row) : null;
  }

  async listForSource(orgId: string, sourceId: string): Promise<MaterializationRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.reader(orgId, session)
      .selectFrom('source_materializations')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('source_id', '=', sourceId)
      .execute();
    return rows.map(mapMaterialization);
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
    return row ? mapProjection(row) : null;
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
    return rows.map(mapProjection);
  }

  async upsertProjection(
    input: MaterializationProjectionRecord,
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
            revision: input.revision,
            last_confirmed_at: input.lastConfirmedAt,
            last_error_code: input.lastErrorCode,
            last_conflict_paths: conflictPaths,
            refresh_required: refreshRequired,
          })
          .onConflict((conflict) =>
            conflict
              .columns(['org_id', 'source_id', 'host_id'])
              .doUpdateSet({
                state: input.state,
                revision: input.revision,
                last_confirmed_at: input.lastConfirmedAt,
                last_error_code: input.lastErrorCode,
                last_conflict_paths: conflictPaths,
                refresh_required: refreshRequired,
              })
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

function mapMaterialization(row: {
  org_id: string;
  source_id: string;
  host_id: string;
  origin: string;
  local_path: string | null;
  state: string;
  last_error: string | null;
  revision: number;
  updated_at: string;
  last_conflict_paths: string;
  refresh_required: number;
}): MaterializationRecord {
  return {
    orgId: row.org_id,
    sourceId: row.source_id,
    hostId: row.host_id,
    origin: asOrigin(row.origin),
    localPath: row.local_path,
    state: asState(row.state),
    lastError: row.last_error,
    revision: row.revision,
    updatedAt: row.updated_at,
    lastConflictPaths: parseConflictPaths(row.last_conflict_paths),
    refreshRequired: row.refresh_required === 1,
  };
}

function mapProjection(row: {
  org_id: string;
  source_id: string;
  host_id: string;
  state: string;
  revision: number;
  last_confirmed_at: string;
  last_error_code: string | null;
  last_conflict_paths: string;
  refresh_required: number;
}): MaterializationProjectionRecord {
  return {
    orgId: row.org_id,
    sourceId: row.source_id,
    hostId: row.host_id,
    state: asState(row.state),
    revision: row.revision,
    lastConfirmedAt: row.last_confirmed_at,
    lastErrorCode: row.last_error_code,
    lastConflictPaths: parseConflictPaths(row.last_conflict_paths),
    refreshRequired: row.refresh_required === 1,
  };
}

function asOrigin(value: string): MaterializationOrigin {
  const parsed = MaterializationOriginSchema.safeParse(value);
  return parsed.success ? parsed.data : 'attached';
}

function asState(value: string): MaterializationState {
  const parsed = MaterializationStateSchema.safeParse(value);
  return parsed.success ? parsed.data : 'absent';
}

function parseConflictPaths(raw: string | null | undefined): string[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((item): item is string => typeof item === 'string' && item.length > 0);
  } catch {
    return [];
  }
}
