import { Injectable } from '@harnesys/brix';
import { ActorKindSchema, ActorStatusSchema, type ActorUnitRole } from '@harnesys/contracts';
import type { Kysely, Selectable, Transaction } from 'kysely';
import type {
  ActorKind,
  ActorListQuery,
  ActorPatch,
  ActorRecord,
  ActorSyncInput,
  ActorUnitMembershipRecord,
  AgentOwnerLink,
} from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { ActorsTable, OrgDB } from '../persistence/schema/org-db.ts';
import { writeExecutorFor } from './org-executor.ts';
import { kyselyExecutorFor } from './org-sqlite-session.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

@Injectable()
export class ActorDirectoryAdapter extends ActorDirectoryPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  private readExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }

  async findById(orgId: string, actorId: string): Promise<ActorRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.readExecutor(orgId, session)
      .selectFrom('actors')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', actorId)
      .executeTakeFirst();
    return row === undefined ? null : toActorRecord(row);
  }

  async findByRef(orgId: string, kind: ActorKind, refId: string): Promise<ActorRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.readExecutor(orgId, session)
      .selectFrom('actors')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('kind', '=', kind)
      .where('ref_id', '=', refId)
      .executeTakeFirst();
    return row === undefined ? null : toActorRecord(row);
  }

  async list(orgId: string, query: ActorListQuery): Promise<ActorRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    let statement = executor.selectFrom('actors').selectAll().where('org_id', '=', orgId);
    if (!query.includeDeparted) {
      statement = statement.where('status', '<>', 'departed');
    }
    if (query.kind !== undefined) {
      statement = statement.where('kind', '=', query.kind);
    }
    if (query.status !== undefined) {
      statement = statement.where('status', '=', query.status);
    }
    if (!query.includeDelegates) {
      statement = statement.where('listed', '=', 1);
    }
    if (query.query !== undefined) {
      const term = `%${query.query}%`;
      statement = statement.where((eb) =>
        eb.or([eb('display_name', 'like', term), eb('handle', 'like', term)]),
      );
    }
    if (query.cursor !== undefined) {
      const cursor = query.cursor;
      statement = statement.where((eb) =>
        eb.or([
          eb('created_at', '>', cursor.createdAt),
          eb.and([eb('created_at', '=', cursor.createdAt), eb('id', '>', cursor.id)]),
        ]),
      );
    }
    const rows = await statement
      .orderBy('created_at', 'asc')
      .orderBy('id', 'asc')
      .limit(query.limit + 1)
      .execute();
    return rows.map(toActorRecord);
  }

  async listAll(orgId: string): Promise<ActorRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('actors')
      .selectAll()
      .where('org_id', '=', orgId)
      .orderBy('created_at', 'asc')
      .orderBy('id', 'asc')
      .execute();
    return rows.map(toActorRecord);
  }

  async listUnitsByActorIds(
    orgId: string,
    actorIds: readonly string[],
  ): Promise<ActorUnitMembershipRecord[]> {
    if (actorIds.length === 0) {
      return [];
    }
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('department_members as member')
      .innerJoin('departments as unit', (join) =>
        join
          .onRef('unit.id', '=', 'member.department_id')
          .onRef('unit.org_id', '=', 'member.org_id'),
      )
      .select([
        'member.actor_id as actor_id',
        'unit.id as unit_id',
        'unit.name as unit_name',
        'member.role as role',
        'member.is_primary as is_primary',
      ])
      .where('member.org_id', '=', orgId)
      .where('member.actor_id', 'in', [...actorIds])
      .orderBy('member.joined_at', 'asc')
      .orderBy('unit.name', 'asc')
      .execute();
    return rows.map((row) => ({
      actorId: row.actor_id,
      unitId: row.unit_id,
      unitName: row.unit_name,
      role: row.role as ActorUnitRole,
      isPrimary: row.is_primary !== 0,
    }));
  }

  async listAgentOwners(orgId: string, agentIds: readonly string[]): Promise<AgentOwnerLink[]> {
    if (agentIds.length === 0) {
      return [];
    }
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    const agentRows = await executor
      .selectFrom('agents')
      .select(['id', 'owner_actor_id'])
      .where('org_id', '=', orgId)
      .where('id', 'in', [...agentIds])
      .execute();
    const ownerIds = [
      ...new Set(
        agentRows.flatMap((row) => (row.owner_actor_id === null ? [] : [row.owner_actor_id])),
      ),
    ];
    const ownerRows =
      ownerIds.length === 0
        ? []
        : await executor
            .selectFrom('actors')
            .selectAll()
            .where('org_id', '=', orgId)
            .where('id', 'in', ownerIds)
            .execute();
    const owners = new Map(ownerRows.map((row) => [row.id, toActorRecord(row)] as const));
    return agentRows.map((row) => ({
      agentId: row.id,
      ownerActorId: row.owner_actor_id,
      owner: row.owner_actor_id === null ? null : (owners.get(row.owner_actor_id) ?? null),
    }));
  }

  async create(input: ActorSyncInput): Promise<ActorRecord> {
    return await orgTransactions().runInTransaction(
      input.orgId,
      async () => {
        await this.provider.openOrg(input.orgId);
        const executor = writeExecutorFor(input.orgId);
        const now = new Date().toISOString();
        const inserted = await executor
          .insertInto('actors')
          .values({
            id: crypto.randomUUID(),
            org_id: input.orgId,
            kind: input.kind,
            ref_id: input.refId,
            display_name: input.displayName,
            handle: input.handle,
            avatar: input.avatar,
            color: input.color,
            status: input.status,
            listed: input.listed ? 1 : 0,
            last_seen_at: null,
            created_at: now,
            updated_at: now,
          })
          .onConflict((conflict) => conflict.columns(['org_id', 'kind', 'ref_id']).doNothing())
          .returningAll()
          .executeTakeFirst();
        if (inserted !== undefined) {
          return toActorRecord(inserted);
        }
        const existing = await executor
          .selectFrom('actors')
          .selectAll()
          .where('org_id', '=', input.orgId)
          .where('kind', '=', input.kind)
          .where('ref_id', '=', input.refId)
          .executeTakeFirst();
        if (existing === undefined) {
          throw new Error(`actor ${input.kind}:${input.refId} was not stored`);
        }
        return toActorRecord(existing);
      },
      'actor create',
    );
  }

  async update(orgId: string, actorId: string, patch: ActorPatch): Promise<ActorRecord | null> {
    const set: Partial<ActorsTable> = { updated_at: new Date().toISOString() };
    if (patch.displayName !== undefined) {
      set.display_name = patch.displayName;
    }
    if (patch.handle !== undefined) {
      set.handle = patch.handle;
    }
    if (patch.avatar !== undefined) {
      set.avatar = patch.avatar;
    }
    if (patch.color !== undefined) {
      set.color = patch.color;
    }
    if (patch.status !== undefined) {
      set.status = patch.status;
    }
    if (patch.listed !== undefined) {
      set.listed = patch.listed ? 1 : 0;
    }
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const row = await writeExecutorFor(orgId)
          .updateTable('actors')
          .set(set)
          .where('org_id', '=', orgId)
          .where('id', '=', actorId)
          .returningAll()
          .executeTakeFirst();
        return row === undefined ? null : toActorRecord(row);
      },
      'actor update',
    );
  }

  async markSeen(orgId: string, actorId: string, seenAt: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .updateTable('actors')
          .set({ last_seen_at: seenAt })
          .where('org_id', '=', orgId)
          .where('id', '=', actorId)
          .where((eb) => eb.or([eb('last_seen_at', 'is', null), eb('last_seen_at', '<', seenAt)]))
          .execute();
      },
      'actor mark seen',
    );
  }
}

export function toActorRecord(row: Selectable<ActorsTable>): ActorRecord {
  return {
    id: row.id,
    orgId: row.org_id,
    kind: ActorKindSchema.parse(row.kind),
    refId: row.ref_id,
    displayName: row.display_name,
    handle: row.handle,
    avatar: row.avatar,
    color: row.color,
    status: ActorStatusSchema.parse(row.status),
    listed: row.listed !== 0,
    lastSeenAt: row.last_seen_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
