import { readFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { ORG_BACKUP_VERSION } from '@harnesys/contracts';
import { OrgBackupInvalidException } from '../../domain/org/org.error.ts';
import {
  DefaultSourceBackupUnavailableException,
  LegacyBackupUnsupportedException,
} from '../../domain/source/source-path.error.ts';
import { pathExists } from './org-data-pack.paths.ts';
import {
  type MaterializationRow,
  PACK_MANIFEST_FILE,
  type PackManifest,
  type SourceRow,
} from './org-data-pack.types.ts';

export async function readPackManifest(unpacked: string): Promise<PackManifest> {
  const path = join(unpacked, PACK_MANIFEST_FILE);
  if (!(await pathExists(path))) {
    throw new OrgBackupInvalidException('data pack manifest is missing');
  }
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(path, 'utf8'));
  } catch {
    throw new OrgBackupInvalidException('data pack manifest is not valid JSON');
  }
  if (typeof raw !== 'object' || raw === null) {
    throw new OrgBackupInvalidException('data pack manifest is invalid');
  }
  const manifest = raw as Partial<PackManifest>;
  if (manifest.version !== ORG_BACKUP_VERSION) {
    throw new LegacyBackupUnsupportedException(
      typeof manifest.version === 'number' ? manifest.version : null,
    );
  }
  if (
    typeof manifest.originHostId !== 'string' ||
    typeof manifest.originDataDir !== 'string' ||
    !Array.isArray(manifest.sources)
  ) {
    throw new OrgBackupInvalidException('data pack manifest is incomplete');
  }
  return manifest as PackManifest;
}

export function assertDefaultSourceMaterialization(row: MaterializationRow | undefined): void {
  const reason = sourceUnavailable(row);
  if (reason !== null) {
    throw new DefaultSourceBackupUnavailableException(reason);
  }
}

export function sourceUnavailable(row: MaterializationRow | undefined): string | null {
  if (row === undefined) {
    return 'the source has no materialization on this host';
  }
  if (row.layout_version < 2) {
    return 'the source uses the legacy layout';
  }
  if (row.state !== 'ready') {
    return `the source is ${row.state}`;
  }
  if (!row.local_path || !isAbsolute(row.local_path)) {
    return 'the source path is missing';
  }
  return null;
}

export function sourceKind(row: SourceRow): 'git' | 'folder' | 'cloud' {
  const distribution = parseJsonObject(row.distributed);
  if (distribution?.kind === 'addon-cloud') {
    return 'cloud';
  }
  const vcs = parseJsonObject(row.vcs_json);
  if (vcs?.engine === 'git') {
    return 'git';
  }
  return 'folder';
}

export function parseJsonObject(raw: string | null): Record<string, unknown> | null {
  if (raw === null) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function rebindDistribution(
  raw: string,
  sourceNodeId: string,
  targetHostId: string,
): string | null {
  const parsed = parseJsonObject(raw);
  if (parsed === null || parsed.kind !== 'host-bound' || parsed.hostId !== sourceNodeId) {
    return null;
  }
  return JSON.stringify({ ...parsed, hostId: targetHostId });
}

export function rebindAvailability(
  raw: string,
  sourceNodeId: string,
  targetHostId: string,
): string | null {
  const parsed = parseJsonObject(raw);
  if (parsed === null || !Array.isArray(parsed.hostIds)) {
    return null;
  }
  const hostIds: unknown[] = [];
  let changed = false;
  for (const hostId of parsed.hostIds) {
    if (hostId === sourceNodeId) {
      changed = true;
      if (!hostIds.includes(targetHostId)) {
        hostIds.push(targetHostId);
      }
      continue;
    }
    if (!hostIds.includes(hostId)) {
      hostIds.push(hostId);
    }
  }
  return changed ? JSON.stringify({ ...parsed, hostIds }) : null;
}
