import type { Database } from 'bun:sqlite';
import type { UserActorSeed } from '../identity-sqlite/identity-user-actor-seed.ts';
import { insertUserActorSeeds } from './org-actor-seed.ts';
import { orgMigrationApplied, runOrgMigration } from './org-migration-runner.ts';
import {
  ACTORS_MIGRATION_VERSION,
  ORG_SQLITE_MIGRATION_VERSIONS,
  ORG_SQLITE_MIGRATIONS,
} from './org-migrations.registry.ts';

export { ORG_SQLITE_MIGRATION_VERSIONS };

export function runOrgMigrations(
  sqlite: Database,
  orgId: string,
  userActorSeeds: readonly UserActorSeed[] = [],
): void {
  for (const migration of ORG_SQLITE_MIGRATIONS) {
    const applied = orgMigrationApplied(sqlite, migration.version);
    if (!applied) {
      migration.prepare?.(sqlite, orgId);
    }
    const needsUserActorSeed =
      migration.version > ACTORS_MIGRATION_VERSION && !applied && userActorSeeds.length > 0;
    runOrgMigration(
      {
        sqlite,
        orgId,
        version: migration.version,
        knownVersions: ORG_SQLITE_MIGRATION_VERSIONS,
        ...(migration.destructive === true ? { destructive: true } : {}),
        ...(needsUserActorSeed
          ? { seed: () => insertUserActorSeeds(sqlite, orgId, userActorSeeds) }
          : {}),
      },
      () => migration.run(sqlite, { orgId, userActorSeeds }),
    );
  }
}
