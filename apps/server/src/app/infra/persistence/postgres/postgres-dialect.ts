import { Kysely, PostgresDialect } from 'kysely';
import type { Pool } from 'pg';
import type { OrgDB } from '../schema/org-db.ts';

export function createPostgresKysely(pool: Pool): Kysely<OrgDB> {
  return new Kysely<OrgDB>({ dialect: new PostgresDialect({ pool }) });
}
