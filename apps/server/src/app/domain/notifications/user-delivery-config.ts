import type { FieldSpec } from '@harnesys/contracts';
import { isUserDeliveryFieldType } from '@harnesys/sdk';

export type UserDeliveryConfigValue = string | number | boolean | null;
export type UserDeliveryConfigInput = Readonly<Record<string, UserDeliveryConfigValue>>;

export interface UserDeliveryConfigIssue {
  key: string;
  message: string;
}

export interface UserDeliveryConfigValidation {
  issues: UserDeliveryConfigIssue[];
  value: Record<string, string>;
}

type NormalizedFieldValue = { ok: true; value: string } | { ok: false; message: string };

interface NormalizedField {
  value?: string;
  issue?: UserDeliveryConfigIssue;
}

export function normalizeUserDeliveryConfig(
  fields: readonly FieldSpec[],
  input?: UserDeliveryConfigInput,
): UserDeliveryConfigValidation {
  const issues: UserDeliveryConfigIssue[] = [];
  const value: Record<string, string> = {};
  const byKey = new Map(fields.map((field) => [field.key, field]));
  const provided = input ?? {};
  for (const key of Object.keys(provided)) {
    if (!byKey.has(key)) {
      issues.push({ key, message: `unknown config field "${key}"` });
    }
  }
  for (const field of fields) {
    const normalized = normalizeField(field, provided);
    if (normalized.issue !== undefined) {
      issues.push(normalized.issue);
    }
    if (normalized.value !== undefined) {
      value[field.key] = normalized.value;
    }
  }
  return { issues, value };
}

function normalizeField(field: FieldSpec, provided: UserDeliveryConfigInput): NormalizedField {
  if (!isUserDeliveryFieldType(field.type)) {
    return issue(field.key, `field "${field.key}" cannot use type "${field.type}"`);
  }
  if (field.optionsFrom !== undefined) {
    return issue(field.key, `field "${field.key}" cannot use optionsFrom`);
  }
  const raw = Object.hasOwn(provided, field.key) ? provided[field.key] : field.default;
  if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
    return field.required ? issue(field.key, `field "${field.key}" is required`) : {};
  }
  const normalized = normalizeFieldValue(field, raw);
  if (!normalized.ok) {
    return issue(field.key, normalized.message);
  }
  if (field.type === 'select' && !isAllowedOption(field, normalized.value)) {
    return issue(field.key, `value for field "${field.key}" is not an allowed option`);
  }
  return { value: normalized.value };
}

function normalizeFieldValue(field: FieldSpec, raw: UserDeliveryConfigValue): NormalizedFieldValue {
  if (field.type === 'boolean') {
    return normalizeBoolean(field, raw);
  }
  if (field.type === 'number') {
    return normalizeNumber(field, raw);
  }
  return normalizeScalar(field, raw);
}

function normalizeBoolean(field: FieldSpec, raw: UserDeliveryConfigValue): NormalizedFieldValue {
  if (typeof raw === 'boolean') {
    return { ok: true, value: raw ? 'true' : 'false' };
  }
  if (typeof raw !== 'string') {
    return failure(`field "${field.key}" must be a boolean`);
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true') {
    return { ok: true, value: 'true' };
  }
  if (normalized === 'false') {
    return { ok: true, value: 'false' };
  }
  return failure(`field "${field.key}" must be a boolean`);
}

function normalizeNumber(field: FieldSpec, raw: UserDeliveryConfigValue): NormalizedFieldValue {
  if (typeof raw === 'number') {
    return Number.isFinite(raw)
      ? { ok: true, value: String(raw) }
      : failure(`field "${field.key}" must be a finite number`);
  }
  if (typeof raw !== 'string') {
    return failure(`field "${field.key}" must be a number`);
  }
  const trimmed = raw.trim();
  const parsed = Number(trimmed);
  if (trimmed === '' || !Number.isFinite(parsed)) {
    return failure(`field "${field.key}" must be a number`);
  }
  return { ok: true, value: String(parsed) };
}

function normalizeScalar(field: FieldSpec, raw: UserDeliveryConfigValue): NormalizedFieldValue {
  if (typeof raw === 'string') {
    return { ok: true, value: raw.trim() };
  }
  if (typeof raw === 'number' || typeof raw === 'boolean') {
    return { ok: true, value: String(raw) };
  }
  return failure(`field "${field.key}" must be a value`);
}

function isAllowedOption(field: FieldSpec, value: string): boolean {
  if (field.options === undefined || field.options.length === 0) {
    return false;
  }
  return field.options.some((option) => option.value === value);
}

function issue(key: string, message: string): NormalizedField {
  return { issue: { key, message } };
}

function failure(message: string): NormalizedFieldValue {
  return { ok: false, message };
}
