import type { Database } from 'bun:sqlite';
import type { Kysely } from 'kysely';
import type { StorageMode } from '../../domain/persistence/storage-mode.ts';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import type { IdentityDB } from './schema/identity-db.ts';
import type { MachineDB } from './schema/machine-db.ts';
import type { OrgDB } from './schema/org-db.ts';

export interface OrgSession {
  readonly orgId: string;
  readonly dialect: StorageMode;
  readonly kysely: Kysely<OrgDB>;
  readonly kyselyReader: Kysely<OrgDB>;
  readonly sqlite?: Database;
  readonly db?: OrgSqliteDb;
}

export interface SqliteOrgSession extends OrgSession {
  readonly dialect: 'sqlite';
  readonly sqlite: Database;
  readonly db: OrgSqliteDb;
}

export interface IdentitySession {
  readonly dialect: 'sqlite' | 'postgres';
  readonly kysely: Kysely<IdentityDB>;
}

export interface MachineSession {
  readonly dialect: 'sqlite' | 'postgres';
  readonly kysely: Kysely<MachineDB>;
}

export interface PersistenceFeatures {
  readonly addonAutomations: boolean;
}

export abstract class IdentityPersistenceProvider {
  abstract openIdentity(): Promise<IdentitySession>;
}

export abstract class MachinePersistenceProvider {
  abstract openMachine(): Promise<MachineSession>;
}

export abstract class PersistenceProvider {
  abstract readonly dialect: StorageMode;
  abstract openOrg(orgId: string): Promise<OrgSession>;

  get features(): PersistenceFeatures {
    return { addonAutomations: this.dialect === 'sqlite' };
  }
}
