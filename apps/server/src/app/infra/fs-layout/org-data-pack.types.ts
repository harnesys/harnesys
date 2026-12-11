import type { Logger } from '@harnesys/brix';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import type { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import type { OrgBackupSourceEntry } from '../../domain/machine/org-data-pack.port.ts';
import type { SourcePathLockPort } from '../../domain/source/path-lock.ts';
import type { PersistenceProvider } from '../persistence/persistence-provider.ts';

export const WORKSPACE_SOURCE_NAME = 'Workspace';
export const LEGACY_SOURCES_DIR = 'sources';
export const LEGACY_WORKSPACE_DIR = 'workspace';
export const EXTERNAL_DIR = 'external';
export const PACK_MANIFEST_FILE = 'manifest.json';
export const RESTORE_SUFFIX = '.harnesys-restore';
export const BACKUP_LEASE_TTL_MS = 60 * 60_000;
export const NOT_INCLUDED = 'not included in backup';

export interface SourceRow {
  id: string;
  org_id: string;
  name: string;
  distributed: string;
  managed: number | boolean;
  vcs_json: string | null;
}

export interface MaterializationRow {
  source_id: string;
  host_id: string;
  local_path: string | null;
  path_key: string | null;
  layout_version: number;
  operation_id: string | null;
  state: string;
  last_error: string | null;
}

export interface ProjectionRow {
  source_id: string;
  host_id: string;
  local_path: string | null;
  path_key: string | null;
  layout_version: number;
  operation_id: string | null;
  state: string;
  last_error_code: string | null;
}

export interface WorktreeRow {
  id: string;
  source_id: string;
  host_id: string;
  path: string | null;
  path_key: string | null;
  is_primary: number | boolean;
  layout_version: number;
  state: string;
  operation_id: string;
}

export interface PackManifest {
  version: number;
  originHostId: string;
  originDataDir: string;
  sources: OrgBackupSourceEntry[];
}

export interface PlannedSource {
  entry: OrgBackupSourceEntry;
  root: string;
  worktrees: Map<string, string>;
}

export interface OrgDataPackContext {
  layout: HostFsLayoutPort;
  machineConfig: MachineConfigPort;
  persistence: PersistenceProvider;
  locks: SourcePathLockPort;
  logger: Logger;
}
