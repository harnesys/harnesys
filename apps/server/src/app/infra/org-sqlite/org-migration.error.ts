import { HttpException } from '@harnesys/brix';

export class OrgMigrationBackupError extends HttpException {
  constructor(orgId: string, reason: string) {
    super(
      503,
      'ORG_MIGRATION_BACKUP_FAILED',
      `Org ${orgId} could not be backed up before a schema migration (${reason}). Free disk space or restore the org database from a working copy, then restart.`,
      { orgId, reason },
    );
  }
}

export class OrgSchemaVersionError extends HttpException {
  constructor(orgId: string, storedVersion: string, supportedVersion: string) {
    super(
      503,
      'ORG_SCHEMA_VERSION_UNSUPPORTED',
      `Org ${orgId} uses schema version ${storedVersion}, newer than this server supports (${supportedVersion}). Update Harnesys or restore this org's backup before serving it.`,
      { orgId, storedVersion, supportedVersion },
    );
  }
}
