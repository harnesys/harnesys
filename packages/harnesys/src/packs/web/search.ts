import {
  DEFAULT_SEARXNG_URL,
  hostnameFromUrl,
  WEB_SEARCH_MAX_RESULTS_DEFAULT,
  WEB_SEARCH_MAX_RESULTS_MAX,
  WEB_SEARCH_MAX_RESULTS_MIN,
  WEB_SEARCH_PROVIDER_NAMES,
  type WebSearchProvider,
} from '@harnesys/contracts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import { type NetHostGate, netHostToolGate } from './net-host-gate.ts';
import type {
  SearchInfobox,
  SearchMeta,
  SearchOptions,
  SearchProvider,
  SearchResult,
  SearchTimeRange,
} from './search-providers.ts';
import { duckduckgoSearch, searxngSearch } from './search-providers.ts';
export type WebSearchProviderName = WebSearchProvider;
export const WEB_SEARCH_PROVIDERS = WEB_SEARCH_PROVIDER_NAMES;
export interface WebSearchPackSpec {
  provider?: WebSearchProviderName;
  searxngUrl?: string;
  maxResults?: number;
}
const DEFAULT_MAX_RESULTS = WEB_SEARCH_MAX_RESULTS_DEFAULT;
const MAX_RESULTS_LIMIT = WEB_SEARCH_MAX_RESULTS_MAX;
const MIN_RESULTS_LIMIT = WEB_SEARCH_MAX_RESULTS_MIN;
const BATCH_LIMIT = 5;
export interface WebSearchInput {
  query?: string;
  queries?: string[];
  max_results?: number;
  language?: string;
  time_range?: SearchTimeRange;
  categories?: string;
  pageno?: number;
  engines?: string[];
}

export function resolveWebSearchSpec(
  override: WebSearchPackSpec,
  orgDefault?: WebSearchPackSpec,
): WebSearchPackSpec {
  const provider = override.provider ?? orgDefault?.provider;
  const searxngUrl = override.searxngUrl ?? orgDefault?.searxngUrl;
  const maxResults = override.maxResults ?? orgDefault?.maxResults;
  return {
    ...(provider !== undefined ? { provider } : {}),
    ...(searxngUrl !== undefined && searxngUrl !== '' ? { searxngUrl } : {}),
    ...(maxResults !== undefined ? { maxResults } : {}),
  };
}
interface WebSearchEntry {
  query: string;
  provider?: WebSearchProviderName;
  results?: SearchResult[];
  error?: string;
  number_of_results?: number;
  engines_used?: string[];
  unresponsive_engines?: string[];
  answers?: string[];
  infoboxes?: SearchInfobox[];
}
type WebSearchMetaFields = Omit<WebSearchEntry, 'query' | 'provider'>;

function searchProviderHost(spec: WebSearchPackSpec): string | undefined {
  if (spec.provider === 'searxng') {
    return hostnameFromUrl(spec.searxngUrl ?? DEFAULT_SEARXNG_URL);
  }
  return hostnameFromUrl('https://html.duckduckgo.com/html/');
}
export function webSearchTool(spec: WebSearchPackSpec, netHost?: NetHostGate): ToolDefinition {
  const providerName: WebSearchProviderName =
    spec.provider === 'searxng' ? 'searxng' : 'duckduckgo';
  const provider =
    spec.provider === 'searxng'
      ? searxngSearch({
          url: spec.searxngUrl ?? DEFAULT_SEARXNG_URL,
          providers: WEB_SEARCH_PROVIDERS,
        })
      : duckduckgoSearch();
  const defaultMaxResults = clampMaxResults(spec.maxResults);
  return tool('web_search', {
    group: 'web_search',
    description:
      'Search the web for current information (facts missing or outdated in the knowledge base). Every entry echoes the `provider` that served it (duckduckgo|searxng); searxng responses also carry engines_used / unresponsive_engines / infoboxes when available. Refinement parameters are accepted only by the searxng provider; passing them with duckduckgo is an error.',
    operations: ['network'],
    sideEffect: 'read',
    input: {
      type: 'object',
      properties: {
        query: { type: 'string', minLength: 1, description: 'A single search request.' },
        queries: {
          type: 'array',
          items: { type: 'string', minLength: 1 },
          minItems: 1,
          maxItems: BATCH_LIMIT,
          description: `Batch of up to ${BATCH_LIMIT} requests; returns an array in request order.`,
        },
        max_results: { type: 'integer', minimum: 1, maximum: MAX_RESULTS_LIMIT },
        language: {
          type: 'string',
          description: 'ISO 639-1 ("pl", "lt", "ru", "en") or "all"; SearXNG only.',
        },
        time_range: {
          type: 'string',
          enum: ['day', 'week', 'month', 'year'],
          description: 'Freshness filter instead of a year in the query; SearXNG only.',
        },
        categories: {
          type: 'string',
          enum: ['general', 'news', 'images'],
          description: 'Engine category; news catches recent appointments; SearXNG only.',
        },
        pageno: {
          type: 'integer',
          minimum: 1,
          description: 'Result page number; SearXNG only.',
        },
        engines: {
          type: 'array',
          items: { type: 'string' },
          description: 'Pin SearXNG engines, e.g. ["bing","startpage"].',
        },
      },
    },
    gate: (_input, scope) => netHostToolGate(searchProviderHost(spec), netHost, scope),
    execute: async (raw) => {
      const input = (raw ?? {}) as WebSearchInput;
      const resolved = resolveQueries(input);
      if ('error' in resolved) {
        return resolved;
      }
      const limit =
        input.max_results === undefined ? defaultMaxResults : clampMaxResults(input.max_results);
      const options = toSearchOptions(input);
      const unsupported = providerName === 'duckduckgo' ? searxngOnlyOptionsOf(options) : [];
      if (unsupported.length > 0) {
        return {
          error: `${unsupported.join(', ')} require the searxng web search provider; current provider is duckduckgo — drop these parameters or set the provider to searxng in org browser settings`,
        };
      }
      const entries = await Promise.all(
        resolved.queries.map((query) => searchOne(provider, providerName, query, options, limit)),
      );
      return entries.length === 1 ? entries[0] : { queries: entries };
    },
  });
}
export function resolveQueries(input: WebSearchInput): { queries: string[] } | { error: string } {
  const raw = [...(input.query === undefined ? [] : [input.query]), ...(input.queries ?? [])];
  const unique: string[] = [];
  for (const item of raw) {
    const trimmed = item.trim();
    if (trimmed !== '' && !unique.includes(trimmed)) {
      unique.push(trimmed);
    }
  }
  if (unique.length === 0) {
    return { error: 'query is required' };
  }
  if (unique.length > BATCH_LIMIT) {
    return { error: `up to ${BATCH_LIMIT} queries per call` };
  }
  return { queries: unique };
}
function searxngOnlyOptionsOf(options: SearchOptions): string[] {
  const names: string[] = [];
  if (options.language !== undefined) {
    names.push('language');
  }
  if (options.timeRange !== undefined) {
    names.push('time_range');
  }
  if (options.categories !== undefined) {
    names.push('categories');
  }
  if (options.pageno !== undefined) {
    names.push('pageno');
  }
  if (options.engines !== undefined) {
    names.push('engines');
  }
  return names;
}
function toSearchOptions(input: WebSearchInput): SearchOptions {
  const language = input.language?.trim().toLowerCase();
  const engines = (input.engines ?? [])
    .map((engine) => engine.trim())
    .filter((engine) => engine !== '');
  return {
    ...(language === undefined || language === '' ? {} : { language }),
    ...(input.time_range === undefined ? {} : { timeRange: input.time_range }),
    ...(input.categories === undefined ? {} : { categories: input.categories }),
    ...(input.pageno === undefined ? {} : { pageno: input.pageno }),
    ...(engines.length === 0 ? {} : { engines }),
  };
}
async function searchOne(
  provider: SearchProvider,
  providerName: WebSearchProviderName,
  query: string,
  options: SearchOptions,
  limit: number,
): Promise<WebSearchEntry> {
  try {
    const response = await provider.search(query, options);
    return {
      query,
      provider: providerName,
      results: response.results.slice(0, limit),
      ...toMetaFields(response.meta),
    };
  } catch (error) {
    return {
      query,
      provider: providerName,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
function toMetaFields(meta: SearchMeta | undefined): WebSearchMetaFields {
  if (meta === undefined) {
    return {};
  }
  return {
    ...(meta.numberOfResults === undefined ? {} : { number_of_results: meta.numberOfResults }),
    ...(meta.enginesUsed === undefined ? {} : { engines_used: meta.enginesUsed }),
    ...(meta.unresponsiveEngines === undefined
      ? {}
      : { unresponsive_engines: meta.unresponsiveEngines }),
    ...(meta.droppedUnusableLinks === undefined
      ? {}
      : { dropped_unusable_links: meta.droppedUnusableLinks }),
    ...(meta.answers === undefined ? {} : { answers: meta.answers }),
    ...(meta.infoboxes === undefined ? {} : { infoboxes: meta.infoboxes }),
  };
}
function clampMaxResults(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < MIN_RESULTS_LIMIT) {
    return DEFAULT_MAX_RESULTS;
  }
  return Math.min(Math.floor(value), MAX_RESULTS_LIMIT);
}
