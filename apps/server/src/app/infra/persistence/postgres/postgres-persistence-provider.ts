import { Configuration, Injectable } from '@harnesys/brix';
import type { Kysely } from 'kysely';
import { Pool, types } from 'pg';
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

const POSTGRES_POOL_MAX = 10;

types.setTypeParser(types.builtins.INT8, (value) => Number(value));

interface PostgresDatabase {
  readonly org: Kysely<OrgDB>;
  readonly identity: Kysely<IdentityDB>;
  readonly machine: Kysely<MachineDB>;
}

@Injectable()
export class PostgresPersistenceProvider
  extends PersistenceProvider
  implements IdentityPersistenceProvider, MachinePersistenceProvider
{
  readonly dialect = 'postgres';
  private readonly databaseUrl: string;
  private pool: Pool | null = null;
  private initialization: Promise<PostgresDatabase> | null = null;

  constructor(@Configuration() config: AppConfig) {
    super();
    this.databaseUrl = config.storage?.databaseUrl.trim() ?? '';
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
    const pool = this.pool;
    this.pool = null;
    this.initialization = null;
    await pool?.end();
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

  private async createDatabase(): Promise<PostgresDatabase> {
    const pool = new Pool({ connectionString: this.databaseUrl, max: POSTGRES_POOL_MAX });
    this.pool = pool;
    const org = createPostgresKysely<OrgDB>(pool);
    const identity = createPostgresKysely<IdentityDB>(pool);
    const machine = createPostgresKysely<MachineDB>(pool);
    try {
      await migrateOrgSchema(org);
      await migrateIdentitySchema(identity);
      await migrateMachineSchema(machine);
      return { org, identity, machine };
    } catch (error) {
      this.pool = null;
      await pool.end();
      throw error;
    }
  }
}
