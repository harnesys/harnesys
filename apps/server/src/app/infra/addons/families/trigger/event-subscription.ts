import type { EventDedup } from '@harnesys/sdk';
import type { TriggerTaskField } from '@harnesys/studio-shared';

export interface SubscriptionEntry {
  addonId: string;
  instanceId: string;
  triggerId: string;
  pattern: string;
  filtersJson: string;
}

export const FIRE_TEXT_LIMIT = 4000;
export const FIELD_VALUE_LIMIT = 200;
export const MAX_FIELDS = 12;

export type FilterResult = 'matched' | 'rejected' | 'invalid';

export function readPayloadPath(payload: unknown, path: string): unknown {
  let current: unknown = payload;
  for (const key of path.split('.')) {
    if (current === null || typeof current !== 'object') {
      return undefined;
    }
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

function sameValue(value: unknown, matcher: unknown): boolean {
  if (value === matcher) {
    return true;
  }
  if (value === undefined || value === null || typeof value === 'object') {
    return JSON.stringify(value) === JSON.stringify(matcher);
  }
  return false;
}

function matchOne(value: unknown, matcher: unknown): boolean {
  if (Array.isArray(matcher)) {
    return matcher.some((candidate) => sameValue(value, candidate));
  }
  if (matcher !== null && typeof matcher === 'object' && !Array.isArray(matcher)) {
    const glob = (matcher as Record<string, unknown>).glob;
    if (typeof glob === 'string') {
      return typeof value === 'string' && new Bun.Glob(glob).match(value);
    }
  }
  return sameValue(value, matcher);
}

export function matchFilters(filtersJson: string, payload: unknown): FilterResult {
  const raw = filtersJson.trim();
  if (raw === '') {
    return 'matched';
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return 'invalid';
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return 'invalid';
  }
  for (const [path, matcher] of Object.entries(parsed as Record<string, unknown>)) {
    if (!matchOne(readPayloadPath(payload, path), matcher)) {
      return 'rejected';
    }
  }
  return 'matched';
}

function runKeyPart(value: unknown): string {
  if (value === undefined || value === null) {
    return '';
  }
  return typeof value === 'object' ? (JSON.stringify(value) ?? '') : String(value);
}

export function resolveRunKey(
  name: string,
  occurredAt: string,
  payload: unknown,
  dedup: EventDedup | undefined,
): string {
  const fields = dedup?.fields ?? [];
  if (dedup === undefined || dedup.byOccurrence === true || fields.length === 0) {
    return `${name}:${occurredAt}`;
  }
  return `${name}:${fields.map((path) => runKeyPart(readPayloadPath(payload, path))).join(':')}`;
}

export function clipText(value: string, max: number): string {
  return value.length <= max ? value : value.slice(0, max);
}

export function payloadText(payload: unknown): string {
  return clipText(JSON.stringify(payload) ?? '', FIRE_TEXT_LIMIT);
}

function collectFields(
  source: Record<string, unknown>,
  prefix: string,
  depth: number,
  out: TriggerTaskField[],
): void {
  for (const [key, value] of Object.entries(source)) {
    if (out.length >= MAX_FIELDS) {
      return;
    }
    if (value === undefined || value === null) {
      continue;
    }
    const path = prefix === '' ? key : `${prefix}.${key}`;
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      out.push({ label: path, value: clipText(String(value), FIELD_VALUE_LIMIT) });
      continue;
    }
    if (depth < 1 && typeof value === 'object' && !Array.isArray(value)) {
      collectFields(value as Record<string, unknown>, path, depth + 1, out);
    }
  }
}

export function flattenPayload(payload: unknown): TriggerTaskField[] {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return [];
  }
  const fields: TriggerTaskField[] = [];
  collectFields(payload as Record<string, unknown>, '', 0, fields);
  return fields;
}

export function parseConfigObject(configJson: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(configJson);
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return null;
  }
  return null;
}

export function filtersOf(config: Record<string, unknown>): string {
  const raw = config.filters;
  if (typeof raw === 'string') {
    return raw;
  }
  if (raw !== undefined && raw !== null && typeof raw === 'object') {
    return JSON.stringify(raw);
  }
  return '';
}
