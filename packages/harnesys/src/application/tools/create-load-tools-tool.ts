import { DEFAULT_TOOL_OUTPUT_MAX_CHARS, MAX_BATCH } from '../../constants.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import {
  isToolState,
  TOOL_EXPOSURES,
  TOOL_STATES,
  type ToolExposure,
  type ToolState,
  tool,
} from '../../ports/tools.ts';
import { resolveToolAlias } from '../tool-aliases.ts';
import type { CapabilityBoundaries, ToolAvailability } from '../tool-availability.ts';
import {
  toolAvailabilityOf,
  toolStateOfBoundary,
  toolUnavailableReason,
  toolWithheldCause,
} from '../tool-availability.ts';
import { nearestToolNames } from '../tool-name-suggest.ts';
import type { BudgetedPage } from './budgeted-page.ts';
import {
  buildBudgetedPage,
  limitError,
  offsetBeyondError,
  toolOutputBudget,
} from './budgeted-page.ts';

export interface LoadToolsOpts {
  discover?: (name: string) => ToolDefinition | undefined;
  boundaries?: CapabilityBoundaries;
}

interface LoadToolsInput {
  names?: string[];
  query?: string;
  exposure?: string;
  state?: string;
  source?: string;
  group?: string;
  detail?: boolean;
  limit?: number;
  offset?: number;
}

const GROUP_PREFIX = 'group:';
const DEFAULT_LISTING_LIMIT = 100;
const MAX_LISTING_LIMIT = 500;
const FILTER_TEXT_MAX_CHARS = 200;
const EXPOSURE_FILTERS = [...TOOL_EXPOSURES, 'none', 'all'] as const;
type ExposureFilter = (typeof EXPOSURE_FILTERS)[number];
type StateFilter = ToolState | 'all';
const STATE_FILTER_VALUES: readonly string[] = [...TOOL_STATES, 'all'];

const WITHHELD_AVAILABILITIES: readonly ToolAvailability[] = [
  'owner-disabled',
  'not-granted',
  'runtime-unavailable',
  'permission-denied',
  'deferred',
];

const UNAVAILABLE_HINT =
  'Names listed as unavailable are withheld for this run by an owner, host, or permission decision; unavailableReasons names the exact cause. Do not report them as bugs, retry, or work around them.';

const LISTING_PARAMS: readonly (keyof LoadToolsInput)[] = [
  'query',
  'exposure',
  'state',
  'source',
  'group',
  'limit',
  'offset',
];

const FILTERS_WITH_NAMES_ERROR =
  'filters apply to listing only: omit names or drop query/exposure/state/source/group/limit/offset';
const EMPTY_LISTING_NOTE =
  'no tools match these filters for this run; call load_tools() without filters, or pass exact names to load';
const NARROW_WITH = 'narrow with query/exposure/state/source/group';

interface ListingFilters {
  exposure: ExposureFilter;
  state: StateFilter;
  limit: number;
  offset: number;
  detail: boolean;
  query?: string;
  source?: string;
  group?: string;
}

interface ListingRow {
  name: string;
  exposure: ToolExposure | null;
  state: ToolState;
  source?: string;
  group?: string;
  loaded?: boolean;
  description?: string;
  reason?: string;
}

interface ListingEnvelope {
  filters: Partial<ListingFilters>;
  count: number;
  total: number;
  offset: number;
  tools: ListingRow[];
  nextOffset?: number;
  note?: string;
}

type ListingResult = ListingEnvelope | { error: string };

function isExposureFilter(value: unknown): value is ExposureFilter {
  return (EXPOSURE_FILTERS as readonly unknown[]).includes(value);
}

function isStateFilter(value: unknown): value is StateFilter {
  return value === 'all' || isToolState(value);
}

function hasListingParam(parsed: LoadToolsInput): boolean {
  return LISTING_PARAMS.some((key) => parsed[key] !== undefined);
}

function parseListingFilters(parsed: LoadToolsInput): ListingFilters | { error: string } {
  const exposure = parsed.exposure ?? 'deferred';
  if (!isExposureFilter(exposure)) {
    return {
      error: `invalid exposure ${JSON.stringify(exposure)}; valid: ${EXPOSURE_FILTERS.join(', ')}`,
    };
  }
  const state = parsed.state ?? 'all';
  if (!isStateFilter(state)) {
    return {
      error: `invalid state ${JSON.stringify(state)}; valid: ${STATE_FILTER_VALUES.join(', ')}`,
    };
  }
  const limit = parsed.limit ?? DEFAULT_LISTING_LIMIT;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LISTING_LIMIT) {
    return {
      error: limitError(MAX_LISTING_LIMIT),
    };
  }
  const offset = parsed.offset ?? 0;
  if (!Number.isInteger(offset) || offset < 0) {
    return {
      error: 'offset must be an integer 0 or greater',
    };
  }
  const query = parsed.query?.trim();
  const source = parsed.source?.trim();
  const group = parsed.group?.trim();
  return {
    exposure,
    state,
    limit,
    offset,
    detail: parsed.detail === true,
    ...(query !== undefined && query !== '' ? { query } : {}),
    ...(source !== undefined && source !== '' ? { source } : {}),
    ...(group !== undefined && group !== '' ? { group } : {}),
  };
}

function listingRows(
  registry: Map<string, ToolDefinition>,
  boundaries: CapabilityBoundaries | undefined,
  loaded: readonly string[],
): ListingRow[] {
  const rows: ListingRow[] = [];
  for (const def of registry.values()) {
    const isLoaded = loaded.includes(def.name);
    const grantedDeferred = !isLoaded && def.exposure === 'deferred';
    rows.push({
      name: def.name,
      exposure: isLoaded ? 'direct' : (def.exposure ?? null),
      state: grantedDeferred ? 'granted-deferred' : 'available',
      ...(def.source !== undefined ? { source: def.source } : {}),
      ...(def.group !== undefined ? { group: def.group } : {}),
      ...(isLoaded ? { loaded: true } : {}),
      description: def.description,
    });
  }
  for (const [name, availability] of boundaries?.tools ?? []) {
    if (availability === 'available' || registry.has(name)) {
      continue;
    }
    rows.push({
      name,
      exposure: availability === 'deferred' ? 'deferred' : null,
      state: toolStateOfBoundary(availability),
      reason: toolUnavailableReason(
        name,
        availability,
        toolWithheldCause(boundaries, name),
        boundaries?.modeSource,
      ),
    });
  }
  return rows;
}

function matchesExposure(row: ListingRow, filter: ExposureFilter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'deferred':
      return row.exposure === 'deferred' && row.loaded !== true;
    case 'direct':
      return row.exposure === 'direct' || row.loaded === true;
    case 'none':
      return row.exposure === null;
  }
}

function rowMatches(row: ListingRow, filters: ListingFilters): boolean {
  if (!matchesExposure(row, filters.exposure)) {
    return false;
  }
  if (filters.state !== 'all' && row.state !== filters.state) {
    return false;
  }
  if (filters.query !== undefined) {
    const needle = filters.query.toLowerCase();
    const inName = row.name.toLowerCase().includes(needle);
    const inDescription = row.description?.toLowerCase().includes(needle) ?? false;
    if (!inName && !inDescription) {
      return false;
    }
  }
  if (filters.source !== undefined && row.source !== filters.source) {
    return false;
  }
  return filters.group === undefined || row.group === filters.group;
}

function compactRow(row: ListingRow): ListingRow {
  return {
    name: row.name,
    exposure: row.exposure,
    state: row.state,
    ...(row.source !== undefined ? { source: row.source } : {}),
    ...(row.group !== undefined ? { group: row.group } : {}),
    ...(row.loaded === true ? { loaded: true } : {}),
    ...(row.reason !== undefined ? { reason: row.reason } : {}),
  };
}

function compareNames(a: ListingRow, b: ListingRow): number {
  if (a.name === b.name) {
    return 0;
  }
  return a.name < b.name ? -1 : 1;
}

function listingNote(page: BudgetedPage<ListingRow>): string | undefined {
  if (page.total === 0) {
    return EMPTY_LISTING_NOTE;
  }
  if (page.count === page.total) {
    return undefined;
  }
  if (page.nextOffset !== undefined) {
    return `showing ${page.count} of ${page.total}; continue with offset=${page.nextOffset} or ${NARROW_WITH}`;
  }
  return `showing ${page.count} of ${page.total}; this is the last page`;
}

function echoFilters(filters: ListingFilters): Partial<ListingFilters> {
  return {
    ...(filters.query !== undefined ? { query: filters.query } : {}),
    ...(filters.exposure !== 'deferred' ? { exposure: filters.exposure } : {}),
    ...(filters.state !== 'all' ? { state: filters.state } : {}),
    ...(filters.source !== undefined ? { source: filters.source } : {}),
    ...(filters.group !== undefined ? { group: filters.group } : {}),
  };
}

function runListing(
  registry: Map<string, ToolDefinition>,
  boundaries: CapabilityBoundaries | undefined,
  loaded: readonly string[],
  parsed: LoadToolsInput,
  budget: number = DEFAULT_TOOL_OUTPUT_MAX_CHARS,
): ListingResult {
  const filters = parseListingFilters(parsed);
  if ('error' in filters) {
    return filters;
  }
  const matched = listingRows(registry, boundaries, loaded)
    .filter((row) => rowMatches(row, filters))
    .sort(compareNames)
    .map((row) => (filters.detail ? row : compactRow(row)));
  if (matched.length > 0 && filters.offset >= matched.length) {
    return {
      error: offsetBeyondError(matched.length, filters.offset, 'filters'),
    };
  }
  const page = buildBudgetedPage(matched, {
    offset: filters.offset,
    limit: filters.limit,
    budget,
  });
  const note = listingNote(page);
  return {
    filters: echoFilters(filters),
    count: page.count,
    total: page.total,
    offset: page.offset,
    tools: page.rows,
    ...(page.nextOffset !== undefined ? { nextOffset: page.nextOffset } : {}),
    ...(note !== undefined ? { note } : {}),
  };
}

const LOAD_TOOLS_DESCRIPTION =
  "Load tool schemas by exact name or group alias, or list this run's tool view. " +
  'Loading: pass names (exact names or group:<name>, for example group:org-admin); deferred tools are not callable until loaded, then call them normally; unknown names and groups return the nearest registered matches, names withheld for this run come back in unavailable. ' +
  'Listing: with no names returns compact rows { name, exposure, state, source?, group?, loaded?, reason? } sorted by name in a budgeted page { filters, count, total, offset, tools, nextOffset?, note? }; by default it lists granted-deferred tools not yet loaded. ' +
  'Listing filters: query (substring of name or description, case-insensitive), exposure (direct, deferred, none or all), state (one ToolState or all), source (exact, e.g. host, pack:core, pack:<name>, mcp:<server>), group (exact); detail:true adds descriptions; limit (integer 1..500, default 100) and offset page the result; follow nextOffset until it is absent. ' +
  'Passing names together with any listing filter or limit/offset is rejected.';

export function createLoadToolsTool(
  registry: Map<string, ToolDefinition>,
  opts: LoadToolsOpts = {},
): ToolDefinition {
  const discover = opts.discover;
  const boundaries = opts.boundaries;
  return tool('load_tools', {
    description: LOAD_TOOLS_DESCRIPTION,
    sideEffect: 'read',
    revealsTools: true,
    input: {
      type: 'object',
      properties: {
        names: {
          type: 'array',
          items: { type: 'string' },
          maxItems: MAX_BATCH,
          description:
            'Exact tool names or group:<name> aliases to load. Omit or pass an empty array to list this run instead: compact rows, sorted by name, filterable and paginated. Listing filters and limit/offset are rejected together with names.',
        },
        query: {
          type: 'string',
          maxLength: FILTER_TEXT_MAX_CHARS,
          description:
            'Listing filter: keep rows whose name or description contains this substring (case-insensitive).',
        },
        exposure: {
          type: 'string',
          description:
            "Listing filter: 'deferred' (default) rows granted deferred and not yet loaded; 'direct' registry rows with direct exposure plus loaded rows; 'none' rows with no granted exposure in this run (withheld at the boundaries, each with a reason); 'all' every row.",
        },
        state: {
          type: 'string',
          description: `Listing filter: one ToolState (${TOOL_STATES.join(', ')}) or 'all' (default).`,
        },
        source: {
          type: 'string',
          maxLength: FILTER_TEXT_MAX_CHARS,
          description:
            'Listing filter: exact row source, for example host, pack:core, pack:<name> or mcp:<server>.',
        },
        group: {
          type: 'string',
          maxLength: FILTER_TEXT_MAX_CHARS,
          description: 'Listing filter: exact ToolDefinition.group of the row.',
        },
        detail: {
          type: 'boolean',
          description:
            'Listing: add each row description (default false: compact rows without it). Bigger rows make smaller pages; nextOffset continues.',
        },
        limit: {
          type: 'integer',
          description: `Listing: maximum whole rows per page, integer 1..${MAX_LISTING_LIMIT}, default ${DEFAULT_LISTING_LIMIT}. The row budget can end a page earlier and nextOffset continues it.`,
        },
        offset: {
          type: 'integer',
          description:
            'Listing: index of the first matched row of this page, integer >= 0, default 0. Pass the previous nextOffset.',
        },
      },
    },
    execute(input, ctx) {
      const parsed = (input ?? {}) as LoadToolsInput;
      const requested = parsed.names ?? [];
      if (requested.length === 0) {
        return runListing(
          registry,
          boundaries,
          ctx?.loadedTools ?? [],
          parsed,
          toolOutputBudget(ctx),
        );
      }
      if (hasListingParam(parsed)) {
        return { error: FILTERS_WITH_NAMES_ERROR };
      }
      const loaded: string[] = [];
      const unknown: string[] = [];
      const unavailable: string[] = [];
      const unavailableReasons: Record<string, string> = {};
      const suggestions: Record<string, string[]> = {};
      const tools: {
        name: string;
        description: string;
        input: unknown;
      }[] = [];
      const groups = groupsOf(registry);
      const seen = new Set<string>();
      const load = (def: ToolDefinition): void => {
        if (seen.has(def.name)) {
          return;
        }
        seen.add(def.name);
        loaded.push(def.name);
        tools.push({ name: def.name, description: def.description, input: def.input });
      };
      for (const request of requested) {
        if (request.startsWith(GROUP_PREFIX)) {
          const group = request.slice(GROUP_PREFIX.length);
          const members = groups.get(group);
          if (members === undefined) {
            unknown.push(request);
            const nearest = nearestToolNames(group, groups.keys());
            if (nearest.length > 0) {
              suggestions[request] = nearest.map((name) => `${GROUP_PREFIX}${name}`);
            }
            continue;
          }
          for (const name of members) {
            const def = registry.get(name);
            if (def !== undefined) {
              load(def);
            }
          }
          continue;
        }
        const alias = resolveToolAlias(request);
        let def = registry.get(request) ?? registry.get(alias);
        if (def === undefined && discover !== undefined) {
          def = discover(request) ?? discover(alias);
          if (def !== undefined) {
            registry.set(def.name, def);
          }
        }
        if (!def) {
          const availability = toolAvailabilityOf(boundaries, request);
          if (availability !== undefined && WITHHELD_AVAILABILITIES.includes(availability)) {
            unavailable.push(request);
            unavailableReasons[request] = toolUnavailableReason(
              request,
              availability,
              toolWithheldCause(boundaries, request),
              boundaries?.modeSource,
            );
            continue;
          }
          unknown.push(request);
          const nearest = nearestToolNames(request, registry.keys());
          if (nearest.length > 0) {
            suggestions[request] = nearest;
          }
          continue;
        }
        load(def);
      }
      return {
        loaded,
        unknown,
        ...(unavailable.length > 0 ? { unavailable } : {}),
        ...(Object.keys(unavailableReasons).length > 0 ? { unavailableReasons } : {}),
        ...(Object.keys(suggestions).length > 0 ? { suggestions } : {}),
        ...(unknown.length > 0 || unavailable.length > 0
          ? {
              hint:
                unknown.length > 0
                  ? `Call load_tools with no names to list every deferred tool available to this run. ${UNAVAILABLE_HINT}`
                  : UNAVAILABLE_HINT,
            }
          : {}),
        tools,
      };
    },
  });
}

function groupsOf(registry: Map<string, ToolDefinition>): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const def of registry.values()) {
    if (def.group === undefined) {
      continue;
    }
    const members = groups.get(def.group);
    if (members === undefined) {
      groups.set(def.group, [def.name]);
    } else {
      members.push(def.name);
    }
  }
  return groups;
}
