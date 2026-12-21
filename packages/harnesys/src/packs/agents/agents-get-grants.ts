import type { AgentGrant } from '../../domain/agent-administration.ts';
import { TOOL_EXPOSURES, TOOL_STATES } from '../../ports/tools.ts';

export const GRANTS_SORTS = ['name', 'state', 'source', 'exposure', 'gate'] as const;
export type GrantsSort = (typeof GRANTS_SORTS)[number];
export const GRANTS_EXPOSURES = [...TOOL_EXPOSURES, 'none', 'all'] as const;
export type GrantsExposure = (typeof GRANTS_EXPOSURES)[number];
export const GRANTS_SOURCES = ['core', 'pack', 'mcp', 'host', 'all'] as const;
export type GrantsSource = (typeof GRANTS_SOURCES)[number];
export const GRANTS_STATES = [...TOOL_STATES, 'all'] as const;
export type GrantsState = (typeof GRANTS_STATES)[number];
export const DEFAULT_GRANTS_LIMIT = 100;
export const MAX_GRANTS_LIMIT = 500;

const GRANTS_PARAM_KEYS = [
  'grantsQuery',
  'grantsState',
  'grantsExposure',
  'grantsSource',
  'grantsGroup',
  'grantsSort',
  'grantsLimit',
  'grantsOffset',
] as const;

export interface GrantsQuery {
  query: string;
  state: GrantsState;
  exposure: GrantsExposure;
  source: GrantsSource;
  group: string;
  sort: GrantsSort;
  limit: number;
  offset: number;
}

export interface GrantsPage {
  grants: AgentGrant[];
  total: number;
  count: number;
  offset: number;
  limit: number;
  nextOffset?: number;
}

function parseOptionalEnum<T extends string>(
  value: unknown,
  fallback: T,
  valid: readonly T[],
  field: string,
): { value: T } | { error: string } {
  if (value === undefined) {
    return { value: fallback };
  }
  if (typeof value !== 'string' || !(valid as readonly string[]).includes(value)) {
    return {
      error: `invalid ${field} ${JSON.stringify(value)}; valid: ${valid.join(', ')}`,
    };
  }
  return { value: value as T };
}

function parseOptionalText(
  value: unknown,
  field: string,
): { value: string | undefined } | { error: string } {
  if (value === undefined) {
    return { value: undefined };
  }
  if (typeof value !== 'string') {
    return { error: `${field} must be a string` };
  }
  const trimmed = value.trim();
  return { value: trimmed.length > 0 ? trimmed : undefined };
}

function isIntegerInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

export function hasGrantsParams(input: Record<string, unknown>): boolean {
  return GRANTS_PARAM_KEYS.some((key) => input[key] !== undefined);
}

export function parseGrantsQuery(
  input: Record<string, unknown>,
): { value: GrantsQuery } | { error: string } {
  const state = parseOptionalEnum(input.grantsState, 'all', GRANTS_STATES, 'grantsState');
  if ('error' in state) {
    return state;
  }
  const exposure = parseOptionalEnum(
    input.grantsExposure,
    'all',
    GRANTS_EXPOSURES,
    'grantsExposure',
  );
  if ('error' in exposure) {
    return exposure;
  }
  const source = parseOptionalEnum(input.grantsSource, 'all', GRANTS_SOURCES, 'grantsSource');
  if ('error' in source) {
    return source;
  }
  const sort = parseOptionalEnum(input.grantsSort, 'name', GRANTS_SORTS, 'grantsSort');
  if ('error' in sort) {
    return sort;
  }
  const query = parseOptionalText(input.grantsQuery, 'grantsQuery');
  if ('error' in query) {
    return query;
  }
  const group = parseOptionalText(input.grantsGroup, 'grantsGroup');
  if ('error' in group) {
    return group;
  }
  const limit = input.grantsLimit ?? DEFAULT_GRANTS_LIMIT;
  if (!isIntegerInRange(limit, 1, MAX_GRANTS_LIMIT)) {
    return { error: `grantsLimit must be an integer 1..${MAX_GRANTS_LIMIT}` };
  }
  const offset = input.grantsOffset ?? 0;
  if (!isIntegerInRange(offset, 0, Number.MAX_SAFE_INTEGER)) {
    return { error: 'grantsOffset must be an integer 0 or greater' };
  }
  return {
    value: {
      query: (query.value ?? '').toLowerCase(),
      state: state.value,
      exposure: exposure.value,
      source: source.value,
      group: group.value ?? '',
      sort: sort.value,
      limit,
      offset,
    },
  };
}

function matchesGrants(grant: AgentGrant, query: GrantsQuery): boolean {
  const hasExposure = grant.exposure !== null && grant.exposure !== undefined;
  const exposureOk =
    query.exposure === 'all' ||
    (query.exposure === 'none' ? !hasExposure : grant.exposure === query.exposure);
  return (
    (query.query === '' || grant.name.toLowerCase().includes(query.query)) &&
    (query.state === 'all' || grant.state === query.state) &&
    exposureOk &&
    (query.source === 'all' || grant.source === query.source) &&
    (query.group === '' || grant.group === query.group)
  );
}

function compareText(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  return left > right ? 1 : 0;
}

function exposureRank(grant: AgentGrant): string {
  if (grant.exposure === 'direct') {
    return '0';
  }
  return grant.exposure === 'deferred' ? '1' : '2';
}

function grantSortValue(grant: AgentGrant, sort: GrantsSort): string {
  switch (sort) {
    case 'name':
      return grant.name;
    case 'state':
      return grant.state;
    case 'source':
      return grant.source;
    case 'exposure':
      return exposureRank(grant);
    case 'gate':
      return grant.gate;
  }
}

function compareGrants(sort: GrantsSort) {
  return (left: AgentGrant, right: AgentGrant): number =>
    compareText(grantSortValue(left, sort), grantSortValue(right, sort)) ||
    compareText(left.name, right.name) ||
    compareText(left.state, right.state) ||
    compareText(left.source, right.source) ||
    compareText(left.gate, right.gate);
}

export function pageGrants(grants: readonly AgentGrant[], query: GrantsQuery): GrantsPage {
  const matched = grants
    .filter((grant) => matchesGrants(grant, query))
    .sort(compareGrants(query.sort));
  const page = matched.slice(query.offset, query.offset + query.limit);
  const nextOffset =
    query.offset + page.length < matched.length ? query.offset + page.length : undefined;
  return {
    grants: page,
    total: matched.length,
    count: page.length,
    offset: query.offset,
    limit: query.limit,
    ...(nextOffset === undefined ? {} : { nextOffset }),
  };
}
