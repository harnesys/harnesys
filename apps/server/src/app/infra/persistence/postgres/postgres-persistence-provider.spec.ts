import { describe, expect, test } from 'bun:test';
import { EventEmitter } from 'node:events';
import type { Pool, PoolConfig } from 'pg';
import type { AppConfig } from '../../../../config.schema.ts';
import { AppConfigSchema } from '../../../../config.schema.ts';
import { RecordingLogger } from '../sqlite/persistence-session.fixture.ts';
import { PostgresConfigurationException } from './postgres-configuration.error.ts';
import {
  POSTGRES_CONNECTION_TIMEOUT_MS,
  POSTGRES_IDENTITY_POOL_MAX,
  POSTGRES_IDLE_TIMEOUT_MS,
  POSTGRES_MACHINE_POOL_MAX,
  POSTGRES_ORG_POOL_MAX,
  type PostgresDatabase,
  PostgresPersistenceProvider,
} from './postgres-persistence-provider.ts';

function configWith(databaseUrl: string | undefined): AppConfig {
  return AppConfigSchema.parse({
    server: {},
    app: { name: 'Harnesys', version: 'test' },
    storage: { mode: '', databaseUrl },
  });
}

async function captureThrown(work: () => unknown): Promise<unknown> {
  try {
    await work();
  } catch (error) {
    return error;
  }
  return undefined;
}

class FakePool extends EventEmitter {
  readonly config: PoolConfig;
  ended = false;
  failEnd = false;

  constructor(config: PoolConfig) {
    super();
    this.config = config;
  }

  async end(): Promise<void> {
    this.ended = true;
    if (this.failEnd) {
      throw new Error('pool end failed');
    }
  }
}

class TestablePostgresPersistenceProvider extends PostgresPersistenceProvider {
  readonly createdPools: FakePool[] = [];
  failMigrationsOnce = false;

  protected override createRawPool(config: PoolConfig): Pool {
    const pool = new FakePool(config);
    this.createdPools.push(pool);
    return pool as never;
  }

  protected override async runMigrations(_database: PostgresDatabase): Promise<void> {
    if (this.failMigrationsOnce) {
      this.failMigrationsOnce = false;
      throw new Error('migration boom');
    }
  }
}

describe('PostgresPersistenceProvider configuration', () => {
  test('rejects openOrg with a typed error when DATABASE_URL is empty', async () => {
    const provider = new PostgresPersistenceProvider(configWith(''));

    const error = await captureThrown(() => provider.openOrg('org-a'));

    expect(error).toBeInstanceOf(PostgresConfigurationException);
    if (!(error instanceof PostgresConfigurationException)) {
      throw new Error('expected PostgresConfigurationException');
    }
    expect(error.errorCode).toBe('POSTGRES_CONFIGURATION_INVALID');
    await provider.onModuleDestroy();
  });

  test('rejects openOrg with a typed error when storage is absent', async () => {
    const config = AppConfigSchema.parse({
      server: {},
      app: { name: 'Harnesys', version: 'test' },
    });
    const provider = new PostgresPersistenceProvider(config);

    const error = await captureThrown(() => provider.openOrg('org-a'));

    expect(error).toBeInstanceOf(PostgresConfigurationException);
    await provider.onModuleDestroy();
  });

  test('onModuleDestroy is a no-op before the pool is opened', async () => {
    const provider = new PostgresPersistenceProvider(configWith('postgres://localhost/unused'));

    await provider.onModuleDestroy();
  });
});

describe('PostgresPersistenceProvider pool hardening', () => {
  test('creates separate org, identity, and machine pools with timeouts and closes all on destroy', async () => {
    const logger = new RecordingLogger();
    const provider = new TestablePostgresPersistenceProvider(
      configWith('postgres://localhost/harnesys'),
      logger,
    );

    const [org, identity, machine] = await Promise.all([
      provider.openOrg('org-a'),
      provider.openIdentity(),
      provider.openMachine(),
    ]);

    expect(org.kysely).not.toBe(identity.kysely as unknown);
    expect(org.kysely).not.toBe(machine.kysely as unknown);
    expect(identity.kysely).not.toBe(machine.kysely as unknown);
    expect(provider.createdPools).toHaveLength(3);
    expect(provider.createdPools.map((pool) => pool.config.max)).toEqual([
      POSTGRES_ORG_POOL_MAX,
      POSTGRES_IDENTITY_POOL_MAX,
      POSTGRES_MACHINE_POOL_MAX,
    ]);
    for (const pool of provider.createdPools) {
      expect(pool.config.connectionTimeoutMillis).toBe(POSTGRES_CONNECTION_TIMEOUT_MS);
      expect(pool.config.idleTimeoutMillis).toBe(POSTGRES_IDLE_TIMEOUT_MS);
      expect(pool.listenerCount('error')).toBe(1);
    }

    // Even if one pool.end() rejects, all 3 pools are closed
    const firstPool = provider.createdPools[0];
    if (firstPool !== undefined) {
      firstPool.failEnd = true;
    }
    await provider.onModuleDestroy();
    expect(provider.createdPools.every((pool) => pool.ended)).toBe(true);
  });

  test('handles emitted pool error events without crashing and logs them', async () => {
    const logger = new RecordingLogger();
    const provider = new TestablePostgresPersistenceProvider(
      configWith('postgres://localhost/harnesys'),
      logger,
    );

    await provider.openOrg('org-a');
    for (const pool of provider.createdPools) {
      expect(() => pool.emit('error', new Error('idle backend disconnected'))).not.toThrow();
    }

    expect(logger.errors).toHaveLength(3);
    expect(logger.errors.map((entry) => entry.msg)).toEqual([
      'postgres idle client error',
      'postgres idle client error',
      'postgres idle client error',
    ]);
    await provider.onModuleDestroy();
  });

  test('handles emitted pool error events without crashing when constructed without a logger', async () => {
    const provider = new TestablePostgresPersistenceProvider(
      configWith('postgres://localhost/harnesys'),
    );

    await provider.openOrg('org-a');
    const orgPool = provider.createdPools[0];
    expect(orgPool).toBeDefined();
    expect(() => orgPool?.emit('error', new Error('idle socket reset'))).not.toThrow();
    await provider.onModuleDestroy();
  });

  test('closes all 3 pools if migrations fail and allows a subsequent retry', async () => {
    const provider = new TestablePostgresPersistenceProvider(
      configWith('postgres://localhost/harnesys'),
    );
    provider.failMigrationsOnce = true;

    const error = await captureThrown(() => provider.openOrg('org-a'));
    expect(error).toBeInstanceOf(Error);
    expect(provider.createdPools).toHaveLength(3);
    expect(provider.createdPools.every((pool) => pool.ended)).toBe(true);

    const session = await provider.openOrg('org-a');
    expect(session.orgId).toBe('org-a');
    expect(provider.createdPools).toHaveLength(6);
    await provider.onModuleDestroy();
  });
});
