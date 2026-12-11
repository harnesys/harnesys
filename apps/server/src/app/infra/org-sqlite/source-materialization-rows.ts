import type { MaterializationOrigin, MaterializationState } from '@harnesys/contracts';
import { MaterializationOriginSchema, MaterializationStateSchema } from '@harnesys/contracts';
import type {
  MaterializationProjectionRecord,
  MaterializationRecord,
} from '../../domain/source/source-materialization.port.ts';
import type { LayoutVersion } from '../../domain/source/source-path.ts';

export function mapMaterializationRow(row: {
  org_id: string;
  source_id: string;
  host_id: string;
  origin: string;
  local_path: string | null;
  path_key: string | null;
  layout_version: number;
  operation_id: string | null;
  state: string;
  last_error: string | null;
  revision: number;
  updated_at: string;
  last_conflict_paths: string;
  refresh_required: number;
}): MaterializationRecord {
  return {
    orgId: row.org_id,
    sourceId: row.source_id,
    hostId: row.host_id,
    origin: asMaterializationOrigin(row.origin),
    localPath: row.local_path,
    pathKey: row.path_key,
    layoutVersion: row.layout_version as LayoutVersion,
    operationId: row.operation_id,
    state: asMaterializationState(row.state),
    lastError: row.last_error,
    revision: row.revision,
    updatedAt: row.updated_at,
    lastConflictPaths: parseMaterializationConflictPaths(row.last_conflict_paths),
    refreshRequired: row.refresh_required === 1,
  };
}

export function mapProjectionRow(row: {
  org_id: string;
  source_id: string;
  host_id: string;
  state: string;
  local_path: string | null;
  path_key: string | null;
  layout_version: number;
  operation_id: string | null;
  revision: number;
  last_confirmed_at: string;
  last_error_code: string | null;
  last_conflict_paths: string;
  refresh_required: number;
}): MaterializationProjectionRecord {
  return {
    orgId: row.org_id,
    sourceId: row.source_id,
    hostId: row.host_id,
    state: asMaterializationState(row.state),
    localPath: row.local_path,
    pathKey: row.path_key,
    layoutVersion: row.layout_version as LayoutVersion,
    operationId: row.operation_id,
    revision: row.revision,
    lastConfirmedAt: row.last_confirmed_at,
    lastErrorCode: row.last_error_code,
    lastConflictPaths: parseMaterializationConflictPaths(row.last_conflict_paths),
    refreshRequired: row.refresh_required === 1,
  };
}

function asMaterializationOrigin(value: string): MaterializationOrigin {
  const parsed = MaterializationOriginSchema.safeParse(value);
  return parsed.success ? parsed.data : 'attached';
}

function asMaterializationState(value: string): MaterializationState {
  const parsed = MaterializationStateSchema.safeParse(value);
  return parsed.success ? parsed.data : 'absent';
}

function parseMaterializationConflictPaths(raw: string | null | undefined): string[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((item): item is string => typeof item === 'string' && item.length > 0);
  } catch {
    return [];
  }
}
