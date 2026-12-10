import { AddonException } from '../addons/errors.ts';
import { PLATFORM_TRIGGER_OWNER } from '../addons/platform-trigger.ts';
import type { EventCatalogEntry } from './event-catalog.port.ts';
import { matchesEventPattern } from './event-name.ts';

export function splitEventPatterns(raw: unknown): string[] {
  if (typeof raw !== 'string') {
    return [];
  }
  return raw
    .split(',')
    .map((pattern) => pattern.trim())
    .filter((pattern) => pattern.length > 0);
}

function commonPrefixLength(left: string, right: string): number {
  const max = Math.min(left.length, right.length);
  let index = 0;
  while (index < max && left[index] === right[index]) {
    index += 1;
  }
  return index;
}

export function nearestEventNames(
  pattern: string,
  entries: readonly EventCatalogEntry[],
  limit = 5,
): string[] {
  const base = pattern.split('*')[0] ?? '';
  const namespace = base.includes(':') ? base.slice(0, base.indexOf(':')) : base;
  return entries
    .map((entry) => ({
      name: entry.name,
      score:
        commonPrefixLength(base, entry.name) +
        (namespace.length > 0 && entry.name.startsWith(`${namespace}:`) ? 100 : 0),
    }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map((entry) => entry.name);
}

function filtersIssue(filters: unknown): string | null {
  if (filters === undefined || filters === null) {
    return null;
  }
  if (typeof filters !== 'string') {
    return 'config.filters must be a JSON string like {"issueId":"…"}';
  }
  const raw = filters.trim();
  if (raw === '') {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return `config.filters is not valid JSON: ${error instanceof Error ? error.message : String(error)}`;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return `config.filters must be a JSON object with dot-path matchers, got ${typeof parsed}; a JSON-encoded string inside the string is double encoding — pass one level only`;
  }
  return null;
}

export function assertSubscriptionConfig(
  addonId: string,
  config: Record<string, unknown>,
  entries: readonly EventCatalogEntry[],
): void {
  if (addonId !== PLATFORM_TRIGGER_OWNER) {
    return;
  }
  const filtersProblem = filtersIssue(config.filters);
  if (filtersProblem !== null) {
    throw new AddonException('invalid_params', 422, filtersProblem);
  }
  const patterns = splitEventPatterns(config.events);
  if (patterns.length === 0) {
    throw new AddonException(
      'invalid_params',
      422,
      'config.events must list at least one event pattern',
    );
  }
  for (const pattern of patterns) {
    if (entries.some((entry) => matchesEventPattern(pattern, entry.name))) {
      continue;
    }
    const nearest = nearestEventNames(pattern, entries);
    throw new AddonException(
      'invalid_params',
      422,
      `Event pattern matches no catalog event: ${pattern}${
        nearest.length === 0 ? '' : ` (nearest: ${nearest.join(', ')})`
      }`,
    );
  }
}
