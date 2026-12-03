import type { Database } from 'bun:sqlite';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { OrgMigrationBackupError } from './org-migration.error.ts';

export const ORG_MIGRATION_BACKUP_KEEP = 3;

export function backupOrgDatabase(sqlite: Database, orgId: string): void {
  const dbPath = sqlite.filename;
  if (dbPath === ':memory:') {
    return;
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = `${dbPath}.bak-${stamp}`;
  try {
    sqlite.exec(`VACUUM INTO '${escapeSqlString(backupPath)}'`);
  } catch (error) {
    throw new OrgMigrationBackupError(
      orgId,
      error instanceof Error ? error.message : String(error),
    );
  }
  pruneOrgBackups(dbPath);
}

export function escapeSqlString(value: string): string {
  return value.replaceAll("'", "''");
}

function pruneOrgBackups(dbPath: string): void {
  const dir = dirname(dbPath);
  const prefix = `${basename(dbPath)}.bak-`;
  if (!existsSync(dir)) {
    return;
  }
  const backups = readdirSync(dir)
    .filter((name) => name.startsWith(prefix))
    .sort()
    .reverse();
  for (const name of backups.slice(ORG_MIGRATION_BACKUP_KEEP)) {
    rmSync(join(dir, name), { force: true });
  }
}
