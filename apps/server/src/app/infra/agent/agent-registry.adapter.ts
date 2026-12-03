import { Injectable } from '@harnesys/brix';
import type { ActorRef } from '@harnesys/contracts';
import { type Kysely, type Selectable, sql, type Transaction } from 'kysely';
import { toAgentPublic } from '../../application/agents/agent.helpers.ts';
import { toActorRef } from '../../domain/actor/actor.ts';
import {
  AgentConflictException,
  AgentNotFoundException,
  AgentValidationException,
} from '../../domain/agent/agent.error.ts';
import type { AgentPatch, AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { DeskEventsPort } from '../../domain/desk/desk-events.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { toActorRecord } from '../org-sqlite/actor-directory.adapter.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { isDatabaseBusy, isUniqueViolation } from '../persistence/db-constraint.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import { rowLocked } from '../persistence/row-lock.query.ts';
import type { ActorsTable, OrgDB } from '../persistence/schema/org-db.ts';
import { sourceRootsOf } from '../persistence/source-roots.query.ts';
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
    return writeExecutorFor(orgId, session);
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
    const primaryUnits = await primaryDepartmentIds(executor, orgId);
    const records = rows.map((row) => toRecord(row, sourceRoots, primaryUnits.get(row.id) ?? null));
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
    return this.pruneOne(
      executor,
      orgId,
      toRecord(
        row,
        await sourceRootsOf(executor, orgId),
        await primaryDepartmentIdOf(executor, orgId, id),
      ),
    );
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
    return this.pruneOne(
      executor,
      orgId,
      toRecord(
        row,
        await sourceRootsOf(executor, orgId),
        await primaryDepartmentIdOf(executor, orgId, row.id),
      ),
    );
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
      const record = await this.pruneOne(executor, rec.orgId, toRecord(row, sourceRoots, null));
      const owner = await ownerRefOf(executor, rec.orgId, row.owner_actor_id);
      this.deskEvents.emit(rec.orgId, {
        type: 'agent',
        agent: toAgentPublic(record, owner),
      });
      return record;
    } catch (err) {
      throw mapAgentConstraintError(err);
    }
  }

  async update(orgId: string, id: string, patch: AgentPatch): Promise<AgentRecord> {
    const session = await this.provider.openOrg(orgId);
    try {
      const record = await this.transactions.runInTransaction(orgId, () =>
        this.updateWithin(writeExecutorFor(orgId, session), session, orgId, id, patch),
      );
      const owner = await this.ownerRef(orgId, session, record.ownerActorId);
      this.deskEvents.emit(orgId, { type: 'agent', agent: toAgentPublic(record, owner) });
      return record;
    } catch (err) {
      throw mapAgentConstraintError(err);
    }
  }

  private async updateWithin(
    executor: OrgExecutor,
    session: OrgSession,
    orgId: string,
    id: string,
    patch: AgentPatch,
  ): Promise<AgentRecord> {
    const sourceRoots = await sourceRootsOf(executor, orgId);
    const existing = await rowLocked(
      executor.selectFrom('agents').selectAll().where('org_id', '=', orgId).where('id', '=', id),
      session,
    ).executeTakeFirst();
    if (existing === undefined) {
      throw new AgentNotFoundException(id);
    }
    const merged = applyPatch(
      toRecord(existing, sourceRoots, await primaryDepartmentIdOf(executor, orgId, id)),
      patch,
    );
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
    return this.pruneOne(
      executor,
      orgId,
      toRecord(row, sourceRoots, await primaryDepartmentIdOf(executor, orgId, id)),
    );
  }

  private async ownerRef(
    orgId: string,
    session: OrgSession,
    ownerActorId: string | null | undefined,
  ): Promise<ActorRef | null> {
    if (ownerActorId === null || ownerActorId === undefined) {
      return null;
    }
    return ownerRefOf(this.readExecutor(orgId, session), orgId, ownerActorId);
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
    owner_actor_id: rec.ownerActorId ?? null,
    placement: '{}',
    execution_profile_id: rec.executionProfileId,
    status: rec.status,
    created_at: rec.createdAt,
    updated_at: rec.updatedAt,
  };
}

async function primaryDepartmentIds(
  executor: OrgExecutor,
  orgId: string,
): Promise<Map<string, string>> {
  const rows = await executor
    .selectFrom('department_members')
    .innerJoin('actors', (join) =>
      join
        .onRef('actors.id', '=', 'department_members.actor_id')
        .onRef('actors.org_id', '=', 'department_members.org_id'),
    )
    .select(['actors.ref_id as agent_id', 'department_members.department_id'])
    .where('department_members.org_id', '=', orgId)
    .where('department_members.is_primary', '=', 1)
    .where('actors.kind', '=', 'agent')
    .execute();
  return new Map(rows.map((row) => [row.agent_id, row.department_id]));
}

async function primaryDepartmentIdOf(
  executor: OrgExecutor,
  orgId: string,
  agentId: string,
): Promise<string | null> {
  const row = await executor
    .selectFrom('department_members')
    .innerJoin('actors', (join) =>
      join
        .onRef('actors.id', '=', 'department_members.actor_id')
        .onRef('actors.org_id', '=', 'department_members.org_id'),
    )
    .select('department_members.department_id')
    .where('department_members.org_id', '=', orgId)
    .where('department_members.is_primary', '=', 1)
    .where('actors.kind', '=', 'agent')
    .where('actors.ref_id', '=', agentId)
    .executeTakeFirst();
  return row?.department_id ?? null;
}

async function ownerRefOf(
  executor: OrgExecutor,
  orgId: string,
  ownerActorId: string | null,
): Promise<ActorRef | null> {
  if (ownerActorId === null) {
    return null;
  }
  const row = await executor
    .selectFrom('actors')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('id', '=', ownerActorId)
    .executeTakeFirst();
  return row === undefined ? null : actorRefOfRow(row);
}

function actorRefOfRow(row: Selectable<ActorsTable>): ActorRef {
  return toActorRef(toActorRecord(row));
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
  if (isDatabaseBusy(err)) {
    throw new AgentConflictException('database busy, retry');
  }
  throw err;
}
