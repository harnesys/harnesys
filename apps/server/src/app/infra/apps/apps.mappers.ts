import type { Selectable } from 'kysely';
import { isAccountErrorCode } from '../../application/apps/access/status-map.ts';
import type { AccountErrorCode } from '../../domain/apps/errors.ts';
import type { FieldValue } from '../../domain/apps/field.ts';
import type {
  AccountRecord,
  AccountStatus,
  AppRecord,
  AppStatus,
  JsonObject,
} from '../../domain/apps/records.ts';
import type { AppAccountsTable, AppsTable } from '../persistence/schema/org-db.ts';

export function toApp(row: Selectable<AppsTable>): AppRecord {
  return {
    id: row.id,
    orgId: row.org_id,
    kind: row.kind,
    label: row.label,
    status: row.status === 'invalid' ? 'invalid' : 'configured',
    lastError: errorCode(row.last_error),
    values: parseFieldValues(row.values_json),
    secretFields: parseStringList(row.secret_fields_json),
    metadata: parseJsonObject(row.metadata_json),
    verifiedAt: row.verified_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toAccount(row: Selectable<AppAccountsTable>): AccountRecord {
  return {
    id: row.id,
    orgId: row.org_id,
    appId: row.app_id ?? null,
    kind: row.kind,
    externalAccountId: row.external_account_id,
    partition: row.partition,
    label: row.label,
    status: accountStatus(row.status),
    lastError: errorCode(row.last_error),
    scopes: parseStringList(row.scopes_json),
    expiresAt: row.expires_at ?? null,
    config: parseFieldValues(row.config_json),
    secretFields: parseStringList(row.secret_fields_json),
    metadata: parseJsonObject(row.metadata_json),
    verifiedAt: row.verified_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function accountStatus(raw: string): AccountStatus {
  if (raw === 'expired' || raw === 'error') {
    return raw;
  }
  return 'connected';
}

export function parseStringList(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return [
        ...new Set(parsed.filter((entry): entry is string => typeof entry === 'string')),
      ].sort();
    }
  } catch {
    return [];
  }
  return [];
}

export function parseFieldValues(raw: string): Record<string, FieldValue> {
  const output: Record<string, FieldValue> = {};
  for (const [key, value] of Object.entries(parseJsonObject(raw))) {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      output[key] = value;
    }
  }
  return output;
}

export function parseJsonObject(raw: string | null): JsonObject {
  if (!raw) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as JsonObject;
    }
  } catch {
    return {};
  }
  return {};
}

export function errorCode(raw: string | null): AccountErrorCode | null {
  if (raw === null) {
    return null;
  }
  return isAccountErrorCode(raw) ? raw : 'unknown';
}

export function appStatus(raw: string): AppStatus {
  return raw === 'invalid' ? 'invalid' : 'configured';
}
