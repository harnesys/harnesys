import type { Database } from 'bun:sqlite';
import type { Kysely } from 'kysely';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import type { OrgDB } from './schema/org-db.ts';

export interface OrgSession {
  readonly orgId: string;
  readonly db: OrgSqliteDb;
  readonly sqlite: Database;
  readonly kysely: Kysely<OrgDB>;
}

export abstract class PersistenceProvider {
  abstract openOrg(orgId: string): Promise<OrgSession>;
}
