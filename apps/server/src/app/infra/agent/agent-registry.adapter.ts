import { Injectable } from '@harnesys/brix';
import { type Kysely, sql, type Transaction } from 'kysely';
import { toAgentPublic } from '../../application/agents/agent.helpers.ts';
import {
  AgentConflictException,
  AgentNotFoundException,
  AgentValidationException,
} from '../../domain/agent/agent.error.ts';
import type { AgentPatch, AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { DeskEventsPort } from '../../domain/desk/desk-events.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { StorageMode } from '../../domain/persistence/storage-mode.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import { rowLocked } from '../persistence/row-lock.query.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { sourceRootsOf } from '../persistence/source-roots.query.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';
import type { SourceRoot } from '../thread/legacy-workspace-ref.ts';
import { packConfig, toRecord } from './agent-config-pack.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

@Injectable()
export class AgentRegistryAdapter extends AgentRegistryPort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
    private readonly deskEvents: DeskEventsPort,
  ) {
    super();
  }

  private readExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }

  private writeExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return transactionExecutorOf(orgId) ?? session.kysely;
  }

  async list(orgId: string): Promise<AgentRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    const sourceRoots = await sourceRootsOf(executor, orgId);
    const rows = await executor
      .selectFrom('agents')
      .selectAll()
      .where('org_id', '=', orgId)
      .execute();
    const records = rows.map((row) => toRecord(row, sourceRoots));
    return this.pruneAll(executor, orgId, records);
  }

  async findById(orgId: string, id: string): Promise<AgentRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    const row = await executor
      .selectFrom('agents')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .executeTakeFirst();
    if (row === undefined) {
      return undefined;
    }
    return this.pruneOne(executor, orgId, toRecord(row, await sourceRootsOf(executor, orgId)));
  }

  async findByName(orgId: string, name: string): Promise<AgentRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    const row = await executor
      .selectFrom('agents')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('name', '=', name)
      .executeTakeFirst();
    if (row === undefined) {
      return undefined;
    }
    return this.pruneOne(executor, orgId, toRecord(row, await sourceRootsOf(executor, orgId)));
  }

  async insert(rec: AgentRecord): Promise<AgentRecord> {
    const session = await this.provider.openOrg(rec.orgId);
    const executor = this.writeExecutor(rec.orgId, session);
    try {
      const sourceRoots = await sourceRootsOf(executor, rec.orgId);
      const row = await executor
        .insertInto('agents')
        .values(toInsert(rec, sourceRoots))
        .returningAll()
        .executeTakeFirst();
      if (row === undefined) {
        throw new Error(`agent ${rec.id} was not stored`);
      }
      const record = await this.pruneOne(executor, rec.orgId, toRecord(row, sourceRoots));
      this.deskEvents.emit(rec.orgId, { type: 'agent', agent: toAgentPublic(record) });
      return record;
    } catch (err) {
      throw mapAgentConstraintError(err);
    }
  }

  async update(orgId: string, id: string, patch: AgentPatch): Promise<AgentRecord> {
    const session = await this.provider.openOrg(orgId);
    try {
      const record = await this.transactions.runInTransaction(orgId, () =>
        this.updateWithin(
          transactionExecutorOf(orgId) ?? session.kysely,
          session.dialect,
          orgId,
          id,
          patch,
        ),
      );
      this.deskEvents.emit(orgId, { type: 'agent', agent: toAgentPublic(record) });
      return record;
    } catch (err) {
      throw mapAgentConstraintError(err);
    }
  }

  private async updateWithin(
    executor: OrgExecutor,
    dialect: StorageMode,
    orgId: string,
    id: string,
    patch: AgentPatch,
  ): Promise<AgentRecord> {
    const sourceRoots = await sourceRootsOf(executor, orgId);
    const existing = await rowLocked(
      executor.selectFrom('agents').selectAll().where('org_id', '=', orgId).where('id', '=', id),
      dialect,
    ).executeTakeFirst();
    if (existing === undefined) {
      throw new AgentNotFoundException(id);
    }
    const merged = applyPatch(toRecord(existing, sourceRoots), patch);
    const row = await executor
      .updateTable('agents')
      .set(toInsert(merged, sourceRoots))
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .returningAll()
      .executeTakeFirst();
    if (row === undefined) {
      throw new AgentNotFoundException(id);
    }
    return this.pruneOne(executor, orgId, toRecord(row, sourceRoots));
  }

  async delete(orgId: string, id: string): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await this.writeExecutor(orgId, session)
      .deleteFrom('agents')
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .execute();
    this.deskEvents.emit(orgId, { type: 'agent-deleted', id });
  }

  private async pruneAll(
    executor: OrgExecutor,
    orgId: string,
    records: AgentRecord[],
  ): Promise<AgentRecord[]> {
    if (!records.some(hasSourceRefs)) {
      return records;
    }
    const known = await knownSourceIds(executor, orgId);
    return records.map((record) => pruneUnknownSources(record, known));
  }

  private async pruneOne(
    executor: OrgExecutor,
    orgId: string,
    record: AgentRecord,
  ): Promise<AgentRecord> {
    if (!hasSourceRefs(record)) {
      return record;
    }
    return pruneUnknownSources(record, await knownSourceIds(executor, orgId));
  }
}

function hasSourceRefs(record: AgentRecord): boolean {
  return record.sharedSourceIds.length > 0 || Object.keys(record.sourceLevels).length > 0;
}

async function knownSourceIds(executor: OrgExecutor, orgId: string): Promise<Set<string>> {
  const result = await sql<{ id: string }>`
    SELECT id FROM sources WHERE org_id = ${orgId}
  `.execute(executor);
  return new Set(result.rows.map((row) => row.id));
}

function pruneUnknownSources(record: AgentRecord, known: Set<string>): AgentRecord {
  if (!hasSourceRefs(record)) {
    return record;
  }
  return {
    ...record,
    sharedSourceIds: record.sharedSourceIds.filter((id) => known.has(id)),
    sourceLevels: Object.fromEntries(
      Object.entries(record.sourceLevels).filter(([id]) => known.has(id)),
    ),
  };
}

function toInsert(rec: AgentRecord, sourceRoots: SourceRoot[]) {
  return {
    id: rec.id,
    org_id: rec.orgId,
    name: rec.name,
    role: rec.role,
    instructions: rec.instructions,
    model: rec.modelId,
    config: JSON.stringify(packConfig(rec, sourceRoots)),
    budget_usd_daily: rec.budgetUsdDaily,
    level: rec.level,
    parent_id: rec.parentId,
    department_id: rec.departmentId,
    placement: '{}',
    execution_profile_id: rec.executionProfileId,
    status: rec.status,
    created_at: rec.createdAt,
    updated_at: rec.updatedAt,
  };
}

function applyPatch(current: AgentRecord, patch: AgentPatch): AgentRecord {
  return {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
}

function mapAgentConstraintError(err: unknown): never {
  if (err instanceof AgentNotFoundException || err instanceof AgentValidationException) {
    throw err;
  }
  if (isUniqueViolation(err)) {
    throw new AgentConflictException('agent name taken in org');
  }
  if (
    typeof err === 'object' &&
    err !== null &&
    (err as { code?: unknown }).code === 'SQLITE_BUSY'
  ) {
    throw new AgentConflictException('database busy, retry');
  }
  throw err;
}
