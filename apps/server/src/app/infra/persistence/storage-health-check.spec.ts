import 'reflect-metadata';
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  HEALTH_CHECK,
  type HealthCheck,
  registerHealthRoutes,
  runHealthChecks,
} from '@harnesys/brix';
import { Hono } from 'hono';
import {
  type CompiledQuery,
  type DatabaseConnection,
  type Driver,
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
  type QueryResult,
} from 'kysely';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import type { IdentityPersistenceProvider, IdentitySession } from './persistence-provider.ts';
import type { IdentityDB } from './schema/identity-db.ts';
import { SqlitePersistenceProvider } from './sqlite/sqlite-persistence-provider.ts';
import { probeStorageHealth, StorageHealthCheck } from './storage-health-check.ts';

function sqliteLayoutAt(home: string): HostFsLayoutPort {
  return {
    ensureHome: () => {
      mkdirSync(home, { recursive: true });
    },
    identityDbPath: () => join(home, 'identity.db'),
    machineDbPath: () => join(home, 'machine.db'),
    orgDbPath: (orgId: string) => join(home, 'orgs', orgId, 'org.db'),
    ensureOrgDir: (orgId: string) => {
      mkdirSync(join(home, 'orgs', orgId), { recursive: true });
    },
  } as HostFsLayoutPort;
}

function fakePostgresProvider(
  executeQuery: (compiledQuery: CompiledQuery) => Promise<QueryResult<Record<string, unknown>>>,
): IdentityPersistenceProvider {
  const connection: DatabaseConnection = {
    executeQuery: <R>(compiledQuery: CompiledQuery): Promise<QueryResult<R>> =>
      executeQuery(compiledQuery) as Promise<QueryResult<R>>,
    streamQuery: async function* () {},
  };
  const driver: Driver = {
    init: async () => {},
    acquireConnection: async () => connection,
    beginTransaction: async () => {},
    commitTransaction: async () => {},
    rollbackTransaction: async () => {},
    releaseConnection: async () => {},
    destroy: async () => {},
  };
  const kysely = new Kysely<IdentityDB>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => driver,
      createIntrospector: (db) => new PostgresIntrospector(db),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
  });

  return {
    openIdentity: async (): Promise<IdentitySession> => ({
      dialect: 'postgres',
      kysely,
    }),
  };
}

describe('StorageHealthCheck', () => {
  const cleanupDirs: string[] = [];
  const providers: SqlitePersistenceProvider[] = [];

  afterEach(async () => {
    for (const provider of providers.splice(0)) {
      await provider.onModuleDestroy();
    }
    for (const dir of cleanupDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('reports up against a healthy SQLite identity database', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'harnesys-storage-health-'));
    cleanupDirs.push(dir);
    const layout = sqliteLayoutAt(dir);
    const sqlite = new SqlitePersistenceProvider(layout);
    providers.push(sqlite);

    const check = new StorageHealthCheck(sqlite);
    expect(check.name).toBe('storage');
    expect(await check.check()).toEqual({ status: 'up' });
  });

  test('reports up against a healthy mocked Postgres SELECT 1 query', async () => {
    const executedSql: string[] = [];
    const provider = fakePostgresProvider(async (query) => {
      executedSql.push(query.sql);
      return { rows: [{ '?column?': 1 }] };
    });

    const check = new StorageHealthCheck(provider);
    expect(await check.check()).toEqual({ status: 'up' });
    expect(executedSql).toEqual(['SELECT 1']);
  });

  test('reports down when SELECT 1 fails', async () => {
    const provider = fakePostgresProvider(async () => {
      throw new Error('connection terminated unexpectedly');
    });

    const check = new StorageHealthCheck(provider);
    expect(await check.check()).toEqual({
      status: 'down',
      message: 'connection terminated unexpectedly',
    });
  });

  test('reports down when opening the database fails', async () => {
    const provider: IdentityPersistenceProvider = {
      openIdentity: async () => {
        throw new Error('ECONNREFUSED');
      },
    };

    const check = new StorageHealthCheck(provider);
    expect(await check.check()).toEqual({
      status: 'down',
      message: 'ECONNREFUSED',
    });
  });

  test('reports down when the query exceeds the bounded timeout', async () => {
    const provider = fakePostgresProvider(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve({ rows: [] }), 500);
        }),
    );

    const result = await probeStorageHealth(provider, 30);
    expect(result).toEqual({
      status: 'down',
      message: 'storage health check timed out after 30ms',
    });
  });

  test('wires into /health/ready returning 503 on failure while /health/live stays 200', async () => {
    const failingCheck: HealthCheck = new StorageHealthCheck(
      fakePostgresProvider(async () => {
        throw new Error('postgres offline');
      }),
    );
    expect(HEALTH_CHECK).toBe('HEALTH_CHECK');

    const app = new Hono();
    registerHealthRoutes(app as never, {
      checks: [failingCheck],
      shuttingDown: () => false,
    });

    const live = await app.fetch(new Request('http://localhost/health/live'));
    expect(live.status).toBe(200);
    expect(await live.json()).toEqual({ status: 'up', checks: [] });

    const ready = await app.fetch(new Request('http://localhost/health/ready'));
    expect(ready.status).toBe(503);
    expect(await ready.json()).toEqual({
      status: 'down',
      checks: [{ name: 'storage', status: 'down', message: 'postgres offline' }],
    });

    const healthyReport = await runHealthChecks([
      new StorageHealthCheck(fakePostgresProvider(async () => ({ rows: [{ ok: 1 }] }))),
    ]);
    expect(healthyReport).toEqual({
      status: 'up',
      checks: [{ name: 'storage', status: 'up' }],
    });
  });
});
