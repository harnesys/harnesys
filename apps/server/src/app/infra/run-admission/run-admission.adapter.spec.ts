import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import {
  type FleetHarness,
  fleetSqliteHarness,
  tempFleetHome,
} from '../org-sqlite/fleet-adapters.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { RunAdmissionAdapter } from './run-admission.adapter.ts';

const HOME = tempFleetHome('run-admission');
const NOW = '2026-12-02T00:00:00.000Z';
const OLD = '2026-12-01T22:00:00.000Z';

function request(orgId: string, runId: string) {
  return {
    orgId,
    runId,
    agentId: 'agent-1',
    boardId: null,
    statusKey: null,
    scopes: [],
  };
}

describe('run admission reconcile grace', () => {
  let harness: FleetHarness;
  let admissions: RunAdmissionAdapter;
  const orgIds: string[] = [];

  beforeAll(() => {
    harness = fleetSqliteHarness(HOME);
    bindOrgTransactions(new OrgTransactionStore(harness.provider, harness.logger));
    admissions = new RunAdmissionAdapter(
      harness.provider,
      new OrgTransactionStore(harness.provider, harness.logger),
    );
  });

  afterAll(async () => {
    unbindOrgTransactions();
    await harness.cleanup(orgIds);
  });

  test('keeps young leases and leases of live runs, drops old terminal or missing ones', async () => {
    const orgId = await harness.createOrg('grace');
    orgIds.push(orgId);
    const session = await harness.provider.openOrg(orgId);
    await session.kysely
      .insertInto('threads')
      .values({ id: 'thread-1', org_id: orgId, title: 'Thread', created_at: NOW, updated_at: NOW })
      .execute();
    await session.kysely
      .insertInto('runs')
      .values([
        {
          run_id: 'run-live',
          org_id: orgId,
          thread_id: 'thread-1',
          agent_name: 'agent-1',
          status: 'running',
          created_at: NOW,
          updated_at: NOW,
        },
        {
          run_id: 'run-done',
          org_id: orgId,
          thread_id: 'thread-1',
          agent_name: 'agent-1',
          status: 'completed',
          created_at: NOW,
          updated_at: NOW,
        },
      ])
      .execute();

    await admissions.admit(request(orgId, 'run-fresh'));
    await session.kysely
      .insertInto('run_admission_leases')
      .values([
        {
          run_id: 'run-live',
          org_id: orgId,
          agent_id: 'agent-1',
          board_id: null,
          status_key: null,
          admitted_at: OLD,
        },
        {
          run_id: 'run-done',
          org_id: orgId,
          agent_id: 'agent-1',
          board_id: null,
          status_key: null,
          admitted_at: OLD,
        },
        {
          run_id: 'run-missing',
          org_id: orgId,
          agent_id: 'agent-1',
          board_id: null,
          status_key: null,
          admitted_at: OLD,
        },
      ])
      .execute();

    await admissions.reconcile(orgId);

    const leaseIds = async () =>
      (
        await session.kysely
          .selectFrom('run_admission_leases')
          .select('run_id')
          .where('org_id', '=', orgId)
          .execute()
      )
        .map((row) => row.run_id)
        .sort();
    expect(await leaseIds()).toEqual(['run-fresh', 'run-live']);

    await admissions.release(orgId, 'run-fresh');
    await admissions.release(orgId, 'run-fresh');
    expect(await leaseIds()).toEqual(['run-live']);
  });

  test('admit prunes stale leases before counting so a leaked lease cannot stall the org', async () => {
    const orgId = await harness.createOrg('self-heal');
    orgIds.push(orgId);
    const session = await harness.provider.openOrg(orgId);
    await session.kysely
      .insertInto('threads')
      .values({ id: 'thread-1', org_id: orgId, title: 'Thread', created_at: NOW, updated_at: NOW })
      .execute();
    await session.kysely
      .insertInto('runs')
      .values({
        run_id: 'run-done',
        org_id: orgId,
        thread_id: 'thread-1',
        agent_name: 'agent-1',
        status: 'completed',
        created_at: NOW,
        updated_at: NOW,
      })
      .execute();
    await session.kysely
      .insertInto('run_admission_leases')
      .values([
        {
          run_id: 'run-done',
          org_id: orgId,
          agent_id: 'agent-1',
          board_id: null,
          status_key: null,
          admitted_at: OLD,
        },
        {
          run_id: 'run-missing',
          org_id: orgId,
          agent_id: 'agent-1',
          board_id: null,
          status_key: null,
          admitted_at: OLD,
        },
      ])
      .execute();

    const decision = await admissions.admit({
      ...request(orgId, 'run-new'),
      scopes: [{ kind: 'organization', id: orgId, label: 'Acme', limit: 1 }],
    });

    expect(decision).toEqual({ kind: 'allowed' });
    const leases = await session.kysely
      .selectFrom('run_admission_leases')
      .select('run_id')
      .where('org_id', '=', orgId)
      .execute();
    expect(leases.map((row) => row.run_id)).toEqual(['run-new']);
  });
});
