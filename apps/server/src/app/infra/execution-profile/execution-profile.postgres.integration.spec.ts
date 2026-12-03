import { afterAll, describe, expect, test } from 'bun:test';
import {
  ExecutionProfileNameTakenException,
  ExecutionProfileNotFoundException,
} from '../../domain/execution-profile/execution-profile.error.ts';
import { LOCAL_EXECUTION_PROFILE_ID } from '../../domain/execution-profile/execution-profile.ts';
import { PostgresPersistenceProvider } from '../persistence/postgres/postgres-persistence-provider.ts';
import {
  DATABASE_URL,
  postgresConfig,
  RUN_POSTGRES,
  uniqueId,
} from '../persistence/postgres/postgres-run-path.fixture.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { ExecutionProfileAdapter } from './execution-profile.adapter.ts';

const describePostgres = RUN_POSTGRES ? describe : describe.skip;
const NOW = '2026-12-02T00:00:00.000Z';

describePostgres('ExecutionProfileAdapter on Postgres', () => {
  const provider = new PostgresPersistenceProvider(postgresConfig(DATABASE_URL));
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());
  const profiles = new ExecutionProfileAdapter(provider, transactions);
  const orgIds: string[] = [];

  async function org(): Promise<string> {
    const orgId = uniqueId('p42c-profile');
    orgIds.push(orgId);
    const session = await provider.openOrg(orgId);
    await session.kysely
      .insertInto('orgs')
      .values({ id: orgId, name: orgId, created_at: NOW, updated_at: NOW })
      .execute();
    return orgId;
  }

  afterAll(async () => {
    const session = await provider.openOrg(orgIds[0] ?? 'cleanup');
    await session.kysely.deleteFrom('orgs').where('id', 'in', orgIds).execute();
    await provider.onModuleDestroy();
  });

  test('CRUD and org-scoped lookups', async () => {
    const orgId = await org();
    const created = await profiles.insert(orgId, { name: '  Build  ' });
    expect((await profiles.findByName(orgId, ' build '))?.id).toBe(created.id);
    expect(
      (await profiles.update(orgId, created.id, { name: 'Docker', isolation: 'container' }))
        .isolation,
    ).toBe('container');
    await expect(profiles.insert(orgId, { name: 'docker' })).rejects.toBeInstanceOf(
      ExecutionProfileNameTakenException,
    );
    expect((await profiles.list(orgId)).map((row) => row.id)).toEqual([created.id]);

    const otherOrg = await org();
    expect(await profiles.findById(otherOrg, created.id)).toBeUndefined();
    await expect(profiles.update(otherOrg, created.id, { name: 'x' })).rejects.toBeInstanceOf(
      ExecutionProfileNotFoundException,
    );
    await expect(profiles.delete(otherOrg, created.id)).rejects.toBeInstanceOf(
      ExecutionProfileNotFoundException,
    );
    expect(await profiles.findById(orgId, created.id)).toBeDefined();
    await profiles.delete(orgId, created.id);
    expect(await profiles.findById(orgId, created.id)).toBeUndefined();
  });

  test('setNodes persists membership and removeNodeFromAll clears it', async () => {
    const orgId = await org();
    const session = await provider.openOrg(orgId);
    for (const nodeId of ['node-1', 'node-2']) {
      await session.kysely
        .insertInto('nodes')
        .values({
          org_id: orgId,
          id: nodeId,
          name: nodeId,
          role: 'worker',
          token_hash: null,
          last_seen_at: null,
          status: 'offline',
          enrolled_at: NOW,
          disk_free_bytes: null,
          disk_total_bytes: null,
          docker_available: null,
        })
        .execute();
    }
    const created = await profiles.insert(orgId, { name: 'Nodes' });
    expect((await profiles.setNodes(orgId, created.id, ['node-1', 'node-2'])).nodeIds).toEqual([
      'node-1',
      'node-2',
    ]);
    await profiles.removeNodeFromAll(orgId, 'node-1');
    expect((await profiles.findById(orgId, created.id))?.nodeIds).toEqual(['node-2']);
  });

  test('concurrent local seeding produces one profile and one default row', async () => {
    const orgId = await org();
    const results = await Promise.all(
      Array.from({ length: 10 }, () => profiles.ensureLocalDefault(orgId, 'relay-1')),
    );
    expect(results.every((row) => row.id === LOCAL_EXECUTION_PROFILE_ID)).toBe(true);
    expect(await profiles.getDefault(orgId)).toBe(LOCAL_EXECUTION_PROFILE_ID);
    const list = await profiles.list(orgId);
    expect(list.filter((row) => row.id === LOCAL_EXECUTION_PROFILE_ID)).toHaveLength(1);
    expect(list.find((row) => row.id === LOCAL_EXECUTION_PROFILE_ID)?.nodeIds).toEqual(['relay-1']);
    const session = await provider.openOrg(orgId);
    const settings = await session.kysely
      .selectFrom('org_execution_settings')
      .select((eb) => eb.fn.countAll<string>().as('count'))
      .where('org_id', '=', orgId)
      .executeTakeFirst();
    expect(Number(settings?.count ?? 0)).toBe(1);

    const other = await profiles.insert(orgId, { name: 'Other' });
    await profiles.setDefault(orgId, other.id);
    expect(await profiles.getDefault(orgId)).toBe(other.id);
    await profiles.ensureLocalDefault(orgId, 'relay-1');
    expect(await profiles.getDefault(orgId)).toBe(other.id);
    await expect(profiles.setDefault(orgId, 'missing')).rejects.toBeInstanceOf(
      ExecutionProfileNotFoundException,
    );
  });

  test('countUsage joins agents and board rules with org scoping', async () => {
    const orgId = await org();
    const session = await provider.openOrg(orgId);
    const profile = await profiles.insert(orgId, { name: 'Usage Target' });
    await profiles.setDefault(orgId, profile.id);
    await session.kysely
      .insertInto('agents')
      .values({
        org_id: orgId,
        id: 'usage-agent',
        name: 'usage-agent',
        role: 'operator',
        instructions: '',
        model: 'm',
        execution_profile_id: profile.id,
        created_at: NOW,
        updated_at: NOW,
      })
      .execute();
    await session.kysely
      .insertInto('agents')
      .values({
        org_id: orgId,
        id: 'other-agent',
        name: 'other-agent',
        role: 'operator',
        instructions: '',
        model: 'm',
        execution_profile_id: null,
        created_at: NOW,
        updated_at: NOW,
      })
      .execute();
    await session.kysely
      .insertInto('issue_boards')
      .values({
        org_id: orgId,
        id: 'usage-board',
        name: 'Usage',
        description: '',
        color: '#6366f1',
        icon: 'kanban-square',
        status: 'active',
        archived_at: null,
        created_at: NOW,
        updated_at: NOW,
      })
      .execute();
    await session.kysely
      .insertInto('board_rules')
      .values({
        org_id: orgId,
        id: 'usage-rule',
        board_id: 'usage-board',
        name: null,
        trigger_type: 'manual',
        trigger_payload: '{}',
        conditions: '[]',
        guards: '[]',
        actions: JSON.stringify([
          {
            type: 'assign',
            target: { kind: 'actor', actorId: 'usage-actor' },
            executionProfileId: profile.id,
          },
        ]),
        position: 0,
        enabled: 1,
        created_by_user_id: null,
        created_at: NOW,
        updated_at: NOW,
      })
      .execute();

    expect(await profiles.countUsage(orgId, profile.id)).toEqual({
      orgDefault: true,
      agents: 1,
      boardRules: 1,
    });

    await session.kysely.deleteFrom('board_rules').where('org_id', '=', orgId).execute();
    await session.kysely.deleteFrom('issue_boards').where('org_id', '=', orgId).execute();
    await session.kysely.deleteFrom('agents').where('org_id', '=', orgId).execute();
  });

  test('deleting an org cascades profiles and settings', async () => {
    const orgId = await org();
    await profiles.ensureLocalDefault(orgId, 'relay-1');
    const session = await provider.openOrg(orgId);
    await session.kysely.deleteFrom('orgs').where('id', '=', orgId).execute();
    expect(await profiles.list(orgId)).toEqual([]);
    expect(await profiles.getDefault(orgId)).toBeUndefined();
  });
});
