import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely';
import { bindStorageMode, unbindStorageMode } from '../../domain/persistence/storage-mode.ts';
import { FakeLayout } from '../addons/catalog/fake-layout.ts';
import { clearPostgresOrg } from '../org-snapshot/org-artifact-reader.ts';
import { teardownOrgSqlite } from '../org-sqlite/org-sqlite-session.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import { PostgresPersistenceProvider } from '../persistence/postgres/postgres-persistence-provider.ts';
import {
  DATABASE_URL,
  postgresConfig,
  RUN_POSTGRES,
  uniqueId,
} from '../persistence/postgres/postgres-run-path.fixture.ts';
import type { HostJobsTable, OrgDB } from '../persistence/schema/org-db.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { HostJobStoreAdapter } from './host-job-store.adapter.ts';

const describePostgres = RUN_POSTGRES ? describe : describe.skip;

class SimulatedPostgresProvider extends PersistenceProvider {
  readonly dialect = 'postgres' as const;

  constructor(private readonly kysely: Kysely<OrgDB>) {
    super();
  }

  override openOrg(orgId: string): Promise<OrgSession> {
    return Promise.resolve({
      orgId,
      dialect: 'postgres',
      kysely: this.kysely,
      kyselyReader: this.kysely,
    });
  }
}

function handleSimulatedSelect<R>(
  lower: string,
  parameters: readonly unknown[],
  runningByHost: ReadonlyMap<string, HostJobsTable>,
): { rows: R[] } {
  // Simulate READ COMMITTED race: initial FOR UPDATE sees empty table before winner commits,
  // while post-conflict SELECT sees the committed winning row.
  if (lower.includes('for update') && !lower.includes("state = 'running'")) {
    return { rows: [] as R[] };
  }
  const key = `${String(parameters[0] ?? '')}:${String(parameters[1] ?? '')}`;
  const existing = runningByHost.get(key);
  return { rows: (existing === undefined ? [] : [existing]) as R[] };
}

function handleSimulatedInsert<R>(
  lower: string,
  parameters: readonly unknown[],
  runningByHost: Map<string, HostJobsTable>,
): { rows: R[] } {
  expect(lower).toContain('on conflict do nothing');
  expect(lower).toContain('returning *');
  const row: HostJobsTable = {
    id: String(parameters[0]),
    org_id: String(parameters[1]),
    host_id: String(parameters[2]),
    kind: String(parameters[3]),
    state: String(parameters[4]),
    steps_json: String(parameters[5]),
    log_text: String(parameters[6]),
    seq: Number(parameters[7]),
    error: (parameters[8] as string | null) ?? null,
    started_at: String(parameters[9]),
    finished_at: (parameters[10] as string | null) ?? null,
  };
  const key = `${row.org_id}:${row.host_id}`;
  if (runningByHost.has(key)) {
    // ON CONFLICT DO NOTHING returns 0 rows without aborting the transaction
    return { rows: [] as R[] };
  }
  runningByHost.set(key, row);
  return { rows: [row] as R[] };
}

function createSimulatedPostgresProvider(): {
  provider: PersistenceProvider;
  executedSql: string[];
} {
  const runningByHost = new Map<string, HostJobsTable>();
  const executedSql: string[] = [];

  const connection = {
    executeQuery: async <R>(compiled: { sql: string; parameters: readonly unknown[] }) => {
      executedSql.push(compiled.sql);
      const lower = compiled.sql.toLowerCase();
      if (lower.startsWith('select')) {
        return handleSimulatedSelect<R>(lower, compiled.parameters, runningByHost);
      }
      if (lower.startsWith('insert into "host_jobs"')) {
        return handleSimulatedInsert<R>(lower, compiled.parameters, runningByHost);
      }
      return { rows: [] as R[] };
    },
    streamQuery: async function* <R>(): AsyncIterableIterator<{ rows: R[] }> {},
  };

  const kysely = new Kysely<OrgDB>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => ({
        init: async () => undefined,
        acquireConnection: async () => connection,
        beginTransaction: async () => undefined,
        commitTransaction: async () => undefined,
        rollbackTransaction: async () => undefined,
        releaseConnection: async () => undefined,
        destroy: async () => undefined,
      }),
      createIntrospector: (db) => new PostgresIntrospector(db),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
  });

  return { provider: new SimulatedPostgresProvider(kysely), executedSql };
}

describe('HostJobStoreAdapter concurrent claims', () => {
  const layouts: FakeLayout[] = [];
  const orgs: Array<{ layout: FakeLayout; orgId: string }> = [];

  afterEach(async () => {
    unbindStorageMode();
    for (const item of orgs.splice(0)) {
      await teardownOrgSqlite(item.layout, item.orgId);
    }
    for (const layout of layouts.splice(0)) {
      rmSync(layout.root, { recursive: true, force: true });
    }
  });

  test('20 concurrent claim calls on SQLite succeed with 1 winner and 19 active followers', async () => {
    bindStorageMode('sqlite');
    const layout = new FakeLayout();
    layouts.push(layout);
    const orgId = 'org-host-job-sqlite';
    orgs.push({ layout, orgId });

    const provider = new SqlitePersistenceProvider(layout);
    const transactions = new OrgTransactionStore(provider, new RecordingLogger());
    const store = new HostJobStoreAdapter(provider, transactions);

    const claims = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        store.claim({
          orgId,
          id: `job-${index}`,
          hostId: 'host-1',
          kind: 'provision',
          steps: [],
          startedAt: `2026-12-28T00:00:${String(index).padStart(2, '0')}.000Z`,
          resumeStepId: 'install',
        }),
      ),
    );

    const winners = claims.filter((claim) => !claim.active);
    const followers = claims.filter((claim) => claim.active);
    expect(winners).toHaveLength(1);
    expect(followers).toHaveLength(19);
    const winnerId = winners[0]?.job.id;
    if (winnerId === undefined) {
      throw new Error('expected winning claim');
    }
    for (const claim of claims) {
      expect(claim.job.id).toBe(winnerId);
      expect(claim.job.state).toBe('running');
      expect(claim.resumed).toBe(false);
    }
  });

  test('20 concurrent claim calls under Postgres ON CONFLICT DO NOTHING race never abort the transaction', async () => {
    bindStorageMode('postgres');
    const { provider, executedSql } = createSimulatedPostgresProvider();
    const transactions = new OrgTransactionStore(provider, new RecordingLogger());
    const store = new HostJobStoreAdapter(provider, transactions);

    const claims = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        store.claim({
          orgId: 'org-pg-race',
          id: `job-${index}`,
          hostId: 'host-1',
          kind: 'provision',
          steps: [],
          startedAt: '2026-12-28T00:00:00.000Z',
          resumeStepId: 'install',
        }),
      ),
    );

    const winners = claims.filter((claim) => !claim.active);
    const followers = claims.filter((claim) => claim.active);
    expect(winners).toHaveLength(1);
    expect(followers).toHaveLength(19);
    const winnerId = winners[0]?.job.id;
    if (winnerId === undefined) {
      throw new Error('expected winning claim');
    }
    for (const claim of claims) {
      expect(claim.job.id).toBe(winnerId);
    }
    expect(
      executedSql.some(
        (sqlText) =>
          sqlText.toLowerCase().includes('on conflict do nothing') &&
          sqlText.toLowerCase().includes('returning *'),
      ),
    ).toBe(true);
  });
});

describePostgres('HostJobStoreAdapter concurrent claims on live Postgres', () => {
  let provider: PostgresPersistenceProvider;
  let session: OrgSession;
  let orgId = '';

  beforeAll(async () => {
    provider = new PostgresPersistenceProvider(postgresConfig(DATABASE_URL));
    orgId = uniqueId('host-job-claim');
    session = await provider.openOrg(orgId);
    const now = new Date().toISOString();
    await session.kysely
      .insertInto('orgs')
      .values({ id: orgId, name: 'Host Job Race', created_at: now, updated_at: now })
      .execute();
  });

  afterAll(async () => {
    if (orgId) {
      await clearPostgresOrg(session.kysely, orgId);
    }
    await provider?.onModuleDestroy();
  });

  test('20 concurrent claims succeed without 25P02 aborted transaction errors', async () => {
    const transactions = new OrgTransactionStore(provider, new RecordingLogger());
    const store = new HostJobStoreAdapter(provider, transactions);

    const claims = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        store.claim({
          orgId,
          id: uniqueId(`job-${index}`),
          hostId: 'host-race-1',
          kind: 'provision',
          steps: [],
          startedAt: new Date().toISOString(),
          resumeStepId: 'install',
        }),
      ),
    );

    const winners = claims.filter((claim) => !claim.active);
    const followers = claims.filter((claim) => claim.active);
    expect(winners).toHaveLength(1);
    expect(followers).toHaveLength(19);
    const winnerId = winners[0]?.job.id;
    if (winnerId === undefined) {
      throw new Error('expected winning claim');
    }
    for (const claim of claims) {
      expect(claim.job.id).toBe(winnerId);
    }
  });
});
