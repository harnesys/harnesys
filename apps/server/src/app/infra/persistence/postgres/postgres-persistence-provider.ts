import { Configuration, Inject, Injectable, Logger } from '@harnesys/brix';
import type { Kysely } from 'kysely';
import { Pool, type PoolConfig, types } from 'pg';
import type { AppConfig } from '../../../../config.schema.ts';
import type { IdentitySession, MachineSession, OrgSession } from '../persistence-provider.ts';
import {
  IdentityPersistenceProvider,
  MachinePersistenceProvider,
  PersistenceProvider,
} from '../persistence-provider.ts';
import type { IdentityDB } from '../schema/identity-db.ts';
import type { MachineDB } from '../schema/machine-db.ts';
import type { OrgDB } from '../schema/org-db.ts';
import { PostgresConfigurationException } from './postgres-configuration.error.ts';
import { createPostgresKysely } from './postgres-dialect.ts';
import { migrateIdentitySchema } from './postgres-identity-migrations.ts';
import { migrateMachineSchema } from './postgres-machine-migrations.ts';
import { migrateOrgSchema } from './postgres-migrations.ts';

export const POSTGRES_ORG_POOL_MAX = 10;
export const POSTGRES_IDENTITY_POOL_MAX = 5;
export const POSTGRES_MACHINE_POOL_MAX = 5;
export const POSTGRES_CONNECTION_TIMEOUT_MS = 10_000;
export const POSTGRES_IDLE_TIMEOUT_MS = 30_000;

types.setTypeParser(types.builtins.INT8, (value) => Number(value));

export interface PostgresDatabase {
  readonly org: Kysely<OrgDB>;
  readonly identity: Kysely<IdentityDB>;
  readonly machine: Kysely<MachineDB>;
}

type PostgresPoolRole = 'org' | 'identity' | 'machine';

@Injectable()
export class PostgresPersistenceProvider
  extends PersistenceProvider
  implements IdentityPersistenceProvider, MachinePersistenceProvider
{
  readonly dialect = 'postgres';
  private readonly databaseUrl: string;
  private readonly logger: Logger | undefined;
  private pools: Pool[] = [];
  private initialization: Promise<PostgresDatabase> | null = null;

  constructor(@Configuration() config: AppConfig, @Inject(Logger) logger?: Logger) {
    super();
    this.databaseUrl = config.storage?.databaseUrl.trim() ?? '';
    this.logger = logger?.child('postgres-persistence');
  }

  override async openOrg(orgId: string): Promise<OrgSession> {
    const database = await this.ensureDatabase();
    return {
      orgId,
      dialect: 'postgres',
      kysely: database.org,
      kyselyReader: database.org,
    };
  }

  async openIdentity(): Promise<IdentitySession> {
    const database = await this.ensureDatabase();
    return {
      dialect: 'postgres',
      kysely: database.identity,
    };
  }

  async openMachine(): Promise<MachineSession> {
    const database = await this.ensureDatabase();
    return {
      dialect: 'postgres',
      kysely: database.machine,
    };
  }

  async onModuleDestroy(): Promise<void> {
    const pools = this.pools;
    this.pools = [];
    this.initialization = null;
    await Promise.allSettled(pools.map((pool) => pool.end()));
  }

  protected createRawPool(config: PoolConfig): Pool {
    return new Pool(config);
  }

  protected async runMigrations(database: PostgresDatabase): Promise<void> {
    await migrateOrgSchema(database.org);
    await migrateIdentitySchema(database.identity);
    await migrateMachineSchema(database.machine);
  }

  private async ensureDatabase(): Promise<PostgresDatabase> {
    if (this.databaseUrl === '') {
      throw new PostgresConfigurationException(
        'DATABASE_URL is empty; the Postgres provider cannot open an org',
      );
    }
    const initialization = this.initialization ?? this.createDatabase();
    this.initialization = initialization;
    try {
      return await initialization;
    } catch (error) {
      if (this.initialization === initialization) {
        this.initialization = null;
      }
      throw error;
    }
  }

  private createPool(role: PostgresPoolRole, max: number): Pool {
    const pool = this.createRawPool({
      connectionString: this.databaseUrl,
      max,
      connectionTimeoutMillis: POSTGRES_CONNECTION_TIMEOUT_MS,
      idleTimeoutMillis: POSTGRES_IDLE_TIMEOUT_MS,
    });
    pool.on('error', (error: Error) => {
      this.handlePoolError(role, error);
    });
    return pool;
  }

  private handlePoolError(role: PostgresPoolRole, error: Error): void {
    const code = (error as { code?: unknown }).code;
    if (this.logger !== undefined) {
      this.logger.error(
        {
          pool: role,
          error: error.message,
          ...(typeof code === 'string' ? { code } : {}),
        },
        'postgres idle client error',
      );
      return;
    }
    process.stderr.write(`[postgres-persistence] idle client error (${role}): ${error.message}\n`);
  }

  private async createDatabase(): Promise<PostgresDatabase> {
    const orgPool = this.createPool('org', POSTGRES_ORG_POOL_MAX);
    const identityPool = this.createPool('identity', POSTGRES_IDENTITY_POOL_MAX);
    const machinePool = this.createPool('machine', POSTGRES_MACHINE_POOL_MAX);
    const pools = [orgPool, identityPool, machinePool];
    this.pools = pools;
    const database: PostgresDatabase = {
      org: createPostgresKysely<OrgDB>(orgPool),
      identity: createPostgresKysely<IdentityDB>(identityPool),
      machine: createPostgresKysely<MachineDB>(machinePool),
    };
    try {
      await this.runMigrations(database);
      return database;
    } catch (error) {
      this.pools = [];
      await Promise.allSettled(pools.map((pool) => pool.end()));
      throw error;
    }
  }
}
