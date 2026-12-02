import type { Kysely } from 'kysely';
import type { OrgDB } from '../schema/org-db.ts';
import { ORG_ADDONS_MIGRATIONS } from './postgres-addons-migrations.ts';
import { ORG_CORE_MIGRATIONS } from './postgres-core-migrations.ts';
import { ORG_FLEET_MIGRATIONS } from './postgres-fleet-migrations.ts';
import { ORG_KNOWLEDGE_MIGRATIONS } from './postgres-knowledge-migrations.ts';
import { ORG_MEMORY_MIGRATIONS } from './postgres-memory-migrations.ts';
import { type PostgresMigration, runPostgresMigrations } from './postgres-migration-runner.ts';
import { ORG_SURFACE_MIGRATIONS } from './postgres-surfaces-migrations.ts';

const ORG_SCHEMA_MIGRATIONS: readonly PostgresMigration[] = [
  ...ORG_CORE_MIGRATIONS,
  ...ORG_SURFACE_MIGRATIONS,
  ...ORG_ADDONS_MIGRATIONS,
  ...ORG_FLEET_MIGRATIONS,
  ...ORG_KNOWLEDGE_MIGRATIONS,
  ...ORG_MEMORY_MIGRATIONS,
];
export async function migrateOrgSchema(database: Kysely<OrgDB>): Promise<void> {
  await runPostgresMigrations(
    database,
    'org_schema_migrations',
    'harnesys_org_schema_migrations',
    ORG_SCHEMA_MIGRATIONS,
  );
}
