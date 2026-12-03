import { afterAll, describe, expect, test } from 'bun:test';
import { AgentConflictException, AgentNotFoundException } from '../../domain/agent/agent.error.ts';
import {
  DepartmentConflictException,
  DepartmentNotFoundException,
} from '../../domain/department/department.error.ts';
import type { DepartmentRecord } from '../../domain/department/department.ts';
import { DepartmentRegistryAdapter } from '../department/department-registry.adapter.ts';
import { PostgresPersistenceProvider } from '../persistence/postgres/postgres-persistence-provider.ts';
import {
  DATABASE_URL,
  postgresConfig,
  RUN_POSTGRES,
  uniqueId,
} from '../persistence/postgres/postgres-run-path.fixture.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { AgentRegistryAdapter } from './agent-registry.adapter.ts';
import { AGENT_T0, agentRecord, RecordingDeskEvents } from './agent-registry.fixture.ts';

const describePostgres = RUN_POSTGRES ? describe : describe.skip;

function departmentOf(orgId: string, id: string, name: string): DepartmentRecord {
  return {
    id,
    orgId,
    name,
    kind: 'department',
    description: '',
    parentId: null,
    createdAt: AGENT_T0,
    updatedAt: AGENT_T0,
  };
}

describePostgres('agents and departments on Postgres', () => {
  const provider = new PostgresPersistenceProvider(postgresConfig(DATABASE_URL));
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());
  const deskEvents = new RecordingDeskEvents();
  const agents = new AgentRegistryAdapter(provider, transactions, deskEvents);
  const departments = new DepartmentRegistryAdapter(provider, transactions, deskEvents);
  const createdOrgIds: string[] = [];

  function orgId(label: string): string {
    const id = uniqueId(`p42b-${label}`);
    createdOrgIds.push(id);
    return id;
  }

  afterAll(async () => {
    if (createdOrgIds.length > 0) {
      const session = await provider.openOrg(createdOrgIds[0] as string);
      await session.kysely.deleteFrom('agents').where('org_id', 'in', createdOrgIds).execute();
      await session.kysely.deleteFrom('departments').where('org_id', 'in', createdOrgIds).execute();
    }
    await provider.onModuleDestroy();
  });

  test('agent CRUD roundtrips on Postgres', async () => {
    const org = orgId('agent-crud');
    const created = await agents.insert(
      agentRecord({
        id: 'agent-1',
        orgId: org,
        name: 'Coder',
        config: { color: 'blue' },
        skills: ['alpha'],
        enabledPlugins: { pluginA: true },
      }),
    );
    expect(created).toMatchObject({
      name: 'Coder',
      config: { color: 'blue' },
      skills: ['alpha'],
      enabledPlugins: { pluginA: true },
    });
    expect((await agents.list(org)).map((row) => row.id)).toEqual(['agent-1']);
    expect((await agents.findByName(org, 'Coder'))?.id).toBe('agent-1');

    const updated = await agents.update(org, 'agent-1', { role: 'reviewer' });
    expect(updated.role).toBe('reviewer');
    expect(updated.skills).toEqual(['alpha']);
    expect((await agents.findById(org, 'agent-1'))?.role).toBe('reviewer');

    await agents.delete(org, 'agent-1');
    expect(await agents.list(org)).toEqual([]);
    await expect(agents.update(org, 'agent-1', { role: 'x' })).rejects.toThrow(
      AgentNotFoundException,
    );
  });

  test('agent names are unique per org on Postgres', async () => {
    const org = orgId('agent-unique');
    await agents.insert(agentRecord({ id: 'agent-1', orgId: org, name: 'Taken' }));
    await agents.insert(agentRecord({ id: 'agent-2', orgId: org, name: 'Other' }));
    await expect(
      agents.insert(agentRecord({ id: 'agent-3', orgId: org, name: 'Taken' })),
    ).rejects.toThrow(AgentConflictException);
    await expect(agents.update(org, 'agent-1', { name: 'Other' })).rejects.toThrow(
      AgentConflictException,
    );
  });

  test('deleting an agent cascades memberships and clears thread and run references', async () => {
    const org = orgId('agent-fk');
    const threadId = uniqueId('thread');
    const runId = uniqueId('run');
    await agents.insert(agentRecord({ id: 'agent-1', orgId: org }));
    const session = await provider.openOrg(org);

    await session.kysely
      .insertInto('threads')
      .values({
        id: threadId,
        org_id: org,
        title: 'thread',
        auto_reply_agent_id: 'agent-1',
        created_at: AGENT_T0,
        updated_at: AGENT_T0,
      })
      .execute();
    const agentActorId = crypto.randomUUID();
    await session.kysely
      .insertInto('actors')
      .values({
        id: agentActorId,
        org_id: org,
        kind: 'agent',
        ref_id: 'agent-1',
        display_name: 'agent-1',
        status: 'active',
        listed: 0,
        created_at: AGENT_T0,
        updated_at: AGENT_T0,
      })
      .execute();
    await session.kysely
      .insertInto('thread_members')
      .values({
        org_id: org,
        thread_id: threadId,
        actor_id: agentActorId,
        role: 'member',
        joined_at: AGENT_T0,
      })
      .execute();
    await session.kysely
      .insertInto('runs')
      .values({
        run_id: runId,
        org_id: org,
        thread_id: threadId,
        agent_id: 'agent-1',
        agent_name: 'Coder',
        status: 'queued',
        created_at: AGENT_T0,
        updated_at: AGENT_T0,
      })
      .execute();

    await agents.delete(org, 'agent-1');

    const thread = await session.kysely
      .selectFrom('threads')
      .select('auto_reply_agent_id')
      .where('org_id', '=', org)
      .where('id', '=', threadId)
      .executeTakeFirstOrThrow();
    const run = await session.kysely
      .selectFrom('runs')
      .select('agent_id')
      .where('org_id', '=', org)
      .where('run_id', '=', runId)
      .executeTakeFirstOrThrow();
    const members = await session.kysely
      .selectFrom('thread_members')
      .select('actor_id')
      .where('org_id', '=', org)
      .where('thread_id', '=', threadId)
      .execute();
    expect(thread.auto_reply_agent_id).toBeNull();
    expect(run.agent_id).toBeNull();
    expect(members).toHaveLength(1);
  });

  test('agent rows are isolated per org on Postgres', async () => {
    const orgA = orgId('agent-iso-a');
    const orgB = orgId('agent-iso-b');
    await agents.insert(agentRecord({ id: 'agent-1', orgId: orgA, name: 'A' }));
    await agents.insert(agentRecord({ id: 'agent-1', orgId: orgB, name: 'B' }));

    expect((await agents.list(orgA)).map((row) => row.name)).toEqual(['A']);
    expect((await agents.list(orgB)).map((row) => row.name)).toEqual(['B']);
    await agents.update(orgA, 'agent-1', { role: 'changed' });
    expect((await agents.findById(orgB, 'agent-1'))?.role).toBe('coder');
  });

  test('concurrent agent updates on Postgres lose no fields', async () => {
    const org = orgId('agent-race');
    await agents.insert(agentRecord({ id: 'agent-race', orgId: org }));
    await Promise.all([
      agents.update(org, 'agent-race', { role: 'reviewer' }),
      agents.update(org, 'agent-race', { instructions: 'second' }),
      agents.update(org, 'agent-race', { modelId: 'model-2' }),
      agents.update(org, 'agent-race', { budgetUsdDaily: 9.5 }),
    ]);

    expect(await agents.findById(org, 'agent-race')).toMatchObject({
      role: 'reviewer',
      instructions: 'second',
      modelId: 'model-2',
      budgetUsdDaily: 9.5,
    });
  });

  test('department CRUD and uniqueness on Postgres', async () => {
    const org = orgId('department-crud');
    const created = await departments.insert(departmentOf(org, 'dep-1', 'Engineering'));
    expect(created.name).toBe('Engineering');
    expect((await departments.list(org)).map((row) => row.id)).toEqual(['dep-1']);
    expect((await departments.findByName(org, 'Engineering'))?.id).toBe('dep-1');

    const updated = await departments.update(org, 'dep-1', { description: 'Platform unit' });
    expect(updated.description).toBe('Platform unit');
    await expect(departments.insert(departmentOf(org, 'dep-2', 'Engineering'))).rejects.toThrow(
      DepartmentConflictException,
    );
    await departments.delete(org, 'dep-1');
    expect(await departments.list(org)).toEqual([]);
    await expect(departments.update(org, 'dep-1', { name: 'x' })).rejects.toThrow(
      DepartmentNotFoundException,
    );
  });

  test('department rows are isolated per org and concurrent updates merge', async () => {
    const orgA = orgId('department-iso-a');
    const orgB = orgId('department-iso-b');
    await departments.insert(departmentOf(orgA, 'dep-1', 'A'));
    await departments.insert(departmentOf(orgB, 'dep-1', 'B'));
    expect((await departments.list(orgA)).map((row) => row.name)).toEqual(['A']);
    expect((await departments.list(orgB)).map((row) => row.name)).toEqual(['B']);

    await Promise.all([
      departments.update(orgA, 'dep-1', { name: 'Platform' }),
      departments.update(orgA, 'dep-1', { description: 'Platform unit' }),
    ]);
    expect(await departments.findById(orgA, 'dep-1')).toMatchObject({
      name: 'Platform',
      description: 'Platform unit',
    });
    expect((await departments.findById(orgB, 'dep-1'))?.description).toBe('');
  });
});
