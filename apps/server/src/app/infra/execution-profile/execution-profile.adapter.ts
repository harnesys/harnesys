import { Injectable } from '@harnesys/brix';
import { sql } from 'kysely';
import {
  ExecutionProfileNotFoundException,
  ExecutionProfileSystemException,
} from '../../domain/execution-profile/execution-profile.error.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import {
  assertProfileUpdatable,
  normalizeProfileName,
  resolveProfileUpdate,
} from '../../domain/execution-profile/execution-profile.rules.ts';
import {
  type CreateExecutionProfileInput,
  type ExecutionProfileRecord,
  LOCAL_EXECUTION_PROFILE_ID,
  LOCAL_EXECUTION_PROFILE_NAME,
  type ProfileUsage,
  type UpdateExecutionProfileInput,
} from '../../domain/execution-profile/execution-profile.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';
import {
  actionsUseProfile,
  defaultProfileIdOf,
  findProfile,
  mapProfileError,
  nodeIdsByProfile,
  nodeIdsOf,
  type OrgExecutor,
  toProfile,
  validateNodes,
} from './execution-profile.queries.ts';

@Injectable()
export class ExecutionProfileAdapter extends ExecutionProfilePort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
  ) {
    super();
  }

  private readExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }

  private writeExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return transactionExecutorOf(orgId) ?? session.kysely;
  }

  async list(orgId: string): Promise<ExecutionProfileRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    const rows = await executor
      .selectFrom('execution_profiles')
      .selectAll()
      .where('org_id', '=', orgId)
      .orderBy('name', 'asc')
      .execute();
    const nodes = await nodeIdsByProfile(executor, orgId);
    return rows.map((row) => toProfile(row, nodes.get(row.id) ?? []));
  }

  async findById(orgId: string, profileId: string): Promise<ExecutionProfileRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    return findProfile(this.readExecutor(orgId, session), orgId, profileId);
  }

  async findByName(orgId: string, name: string): Promise<ExecutionProfileRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    const row = await executor
      .selectFrom('execution_profiles')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('normalized_name', '=', normalizeProfileName(name))
      .executeTakeFirst();
    return row === undefined ? undefined : toProfile(row, await nodeIdsOf(executor, orgId, row.id));
  }

  async insert(orgId: string, input: CreateExecutionProfileInput): Promise<ExecutionProfileRecord> {
    const session = await this.provider.openOrg(orgId);
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const name = input.name.trim();
    try {
      await this.writeExecutor(orgId, session)
        .insertInto('execution_profiles')
        .values({
          org_id: orgId,
          id,
          name,
          system: false,
          normalized_name: normalizeProfileName(name),
          isolation: 'host',
          docker_image: null,
          created_at: now,
          updated_at: now,
        })
        .execute();
    } catch (err) {
      throw mapProfileError(err, name);
    }
    return {
      id,
      orgId,
      name,
      system: false,
      nodeIds: [],
      isolation: 'host',
      dockerImage: null,
    };
  }

  async update(
    orgId: string,
    profileId: string,
    input: UpdateExecutionProfileInput,
  ): Promise<ExecutionProfileRecord> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.writeExecutor(orgId, session);
    const existing = await findProfile(executor, orgId, profileId);
    if (!existing) {
      throw new ExecutionProfileNotFoundException(profileId);
    }
    assertProfileUpdatable(existing, input);
    const next = resolveProfileUpdate(existing, input);
    try {
      await executor
        .updateTable('execution_profiles')
        .set({
          name: next.name,
          normalized_name: normalizeProfileName(next.name),
          isolation: next.isolation,
          docker_image: next.dockerImage,
          updated_at: new Date().toISOString(),
        })
        .where('org_id', '=', orgId)
        .where('id', '=', profileId)
        .execute();
    } catch (err) {
      throw mapProfileError(err, next.name);
    }
    return { ...existing, ...next, nodeIds: await nodeIdsOf(executor, orgId, profileId) };
  }

  async setNodes(
    orgId: string,
    profileId: string,
    nodeIds: string[],
  ): Promise<ExecutionProfileRecord> {
    const session = await this.provider.openOrg(orgId);
    await this.transactions.runInTransaction(orgId, async () => {
      const executor = transactionExecutorOf(orgId) ?? session.kysely;
      const existing = await findProfile(executor, orgId, profileId);
      if (!existing) {
        throw new ExecutionProfileNotFoundException(profileId);
      }
      await validateNodes(executor, session, orgId, nodeIds);
      const now = new Date().toISOString();
      await executor
        .deleteFrom('execution_profile_nodes')
        .where('org_id', '=', orgId)
        .where('profile_id', '=', profileId)
        .execute();
      if (nodeIds.length > 0) {
        await executor
          .insertInto('execution_profile_nodes')
          .values(
            nodeIds.map((nodeId) => ({
              org_id: orgId,
              profile_id: profileId,
              node_id: nodeId,
              created_at: now,
            })),
          )
          .execute();
      }
      await executor
        .updateTable('execution_profiles')
        .set({ updated_at: now })
        .where('org_id', '=', orgId)
        .where('id', '=', profileId)
        .execute();
    });
    const updated = await this.findById(orgId, profileId);
    if (updated === undefined) {
      throw new ExecutionProfileNotFoundException(profileId);
    }
    return updated;
  }

  async removeNodeFromAll(orgId: string, nodeId: string): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await this.transactions.runInTransaction(orgId, async () => {
      const executor = transactionExecutorOf(orgId) ?? session.kysely;
      const now = new Date().toISOString();
      await executor
        .updateTable('execution_profiles')
        .set({ updated_at: now })
        .where('org_id', '=', orgId)
        .where('id', 'in', (eb) =>
          eb
            .selectFrom('execution_profile_nodes')
            .select('profile_id')
            .where('org_id', '=', orgId)
            .where('node_id', '=', nodeId),
        )
        .execute();
      await executor
        .deleteFrom('execution_profile_nodes')
        .where('org_id', '=', orgId)
        .where('node_id', '=', nodeId)
        .execute();
    });
  }

  async getDefault(orgId: string): Promise<string | undefined> {
    const session = await this.provider.openOrg(orgId);
    return defaultProfileIdOf(this.readExecutor(orgId, session), orgId);
  }

  async setDefault(orgId: string, profileId: string): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    const profile = await findProfile(this.readExecutor(orgId, session), orgId, profileId);
    if (!profile) {
      throw new ExecutionProfileNotFoundException(profileId);
    }
    const now = new Date().toISOString();
    await this.writeExecutor(orgId, session)
      .insertInto('org_execution_settings')
      .values({ org_id: orgId, default_profile_id: profileId, updated_at: now })
      .onConflict((conflict) =>
        conflict.column('org_id').doUpdateSet({
          default_profile_id: profileId,
          updated_at: now,
        }),
      )
      .execute();
  }

  async delete(orgId: string, profileId: string): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.writeExecutor(orgId, session);
    const existing = await findProfile(executor, orgId, profileId);
    if (!existing) {
      throw new ExecutionProfileNotFoundException(profileId);
    }
    if (existing.system) {
      throw new ExecutionProfileSystemException('cannot delete system profile');
    }
    await executor
      .deleteFrom('execution_profiles')
      .where('org_id', '=', orgId)
      .where('id', '=', profileId)
      .execute();
  }

  async ensureLocalDefault(orgId: string, relayNodeId: string): Promise<ExecutionProfileRecord> {
    const session = await this.provider.openOrg(orgId);
    const now = new Date().toISOString();
    await this.transactions.runInTransaction(orgId, async () => {
      const executor = transactionExecutorOf(orgId) ?? session.kysely;
      await executor
        .insertInto('execution_profiles')
        .values({
          org_id: orgId,
          id: LOCAL_EXECUTION_PROFILE_ID,
          name: LOCAL_EXECUTION_PROFILE_NAME,
          system: true,
          normalized_name: normalizeProfileName(LOCAL_EXECUTION_PROFILE_NAME),
          isolation: 'host',
          docker_image: null,
          created_at: now,
          updated_at: now,
        })
        .onConflict((conflict) => conflict.doNothing())
        .execute();
      await executor
        .insertInto('execution_profile_nodes')
        .values({
          org_id: orgId,
          profile_id: LOCAL_EXECUTION_PROFILE_ID,
          node_id: relayNodeId,
          created_at: now,
        })
        .onConflict((conflict) => conflict.doNothing())
        .execute();
      await executor
        .insertInto('org_execution_settings')
        .values({
          org_id: orgId,
          default_profile_id: LOCAL_EXECUTION_PROFILE_ID,
          updated_at: now,
        })
        .onConflict((conflict) =>
          conflict.column('org_id').doUpdateSet({
            default_profile_id: sql`coalesce(org_execution_settings.default_profile_id, excluded.default_profile_id)`,
            updated_at: sql`case when org_execution_settings.default_profile_id is null then excluded.updated_at else org_execution_settings.updated_at end`,
          }),
        )
        .execute();
    });
    const sessionAfter = await this.provider.openOrg(orgId);
    const profile = await findProfile(
      this.readExecutor(orgId, sessionAfter),
      orgId,
      LOCAL_EXECUTION_PROFILE_ID,
    );
    if (profile === undefined) {
      throw new ExecutionProfileNotFoundException(LOCAL_EXECUTION_PROFILE_ID);
    }
    return profile;
  }

  async countUsage(orgId: string, profileId: string): Promise<ProfileUsage> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    const defaultProfileId = await defaultProfileIdOf(executor, orgId);
    const agents = await sql<{ count: number | string }>`
      SELECT count(*) AS count FROM agents
      WHERE org_id = ${orgId} AND execution_profile_id = ${profileId}
    `.execute(executor);
    const rules = await sql<{ actions: string }>`
      SELECT actions FROM board_rules WHERE org_id = ${orgId}
    `.execute(executor);
    let boardRules = 0;
    for (const row of rules.rows) {
      if (actionsUseProfile(row.actions, profileId)) {
        boardRules += 1;
      }
    }
    return {
      orgDefault: defaultProfileId === profileId,
      agents: Number(agents.rows[0]?.count ?? 0),
      boardRules,
    };
  }
}
