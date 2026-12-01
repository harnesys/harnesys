import type { Database } from 'bun:sqlite';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';

export interface OrgSession {
  readonly orgId: string;
  readonly db: OrgSqliteDb;
  readonly sqlite: Database;
  close(): Promise<void>;
}

export abstract class PersistenceProvider {
  abstract openOrg(orgId: string): Promise<OrgSession>;
  abstract close(): Promise<void>;
}
