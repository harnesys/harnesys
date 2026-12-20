import { CORE_SERVICE_TOOLS } from '../../application/tool-availability.ts';
import * as listing from '../../application/tools/budgeted-page.ts';
import { DEFAULT_TOOL_OUTPUT_MAX_CHARS } from '../../constants.ts';
import type { AgentDeadRef, AgentGrant } from '../../domain/agent-administration.ts';
import type { PackInventoryGroup, PackToolInfo } from '../../ports/agents-catalog.ts';
import {
  type SideEffect,
  TOOL_EXPOSURES,
  TOOL_STATES,
  type ToolDefinition,
  type ToolExposure,
  type ToolState,
  tool,
} from '../../ports/tools.ts';
import type { CreateAgentsToolsParams } from './create-agents-tools.ts';
import { runGuard } from './run-guard.ts';
import { scopeFor } from './scope-for.ts';

const CATALOG_SCOPES = ['deployment', 'agent'] as const;
type CatalogScope = (typeof CATALOG_SCOPES)[number];
const EXPOSURE_FILTERS = [...TOOL_EXPOSURES, 'none', 'all'] as const;
type ExposureFilter = (typeof EXPOSURE_FILTERS)[number];
const STATE_FILTERS = [...TOOL_STATES, 'all'] as const;
type StateFilter = (typeof STATE_FILTERS)[number];
const DEFAULT_CATALOG_LIMIT = 100;
const MAX_CATALOG_LIMIT = 500;
const FILTER_TEXT_MAX_CHARS = 200;
function textFilter(description: string): {
  type: string;
  maxLength: number;
  description: string;
} {
  return { type: 'string', maxLength: FILTER_TEXT_MAX_CHARS, description };
}
const CORE_SERVICE_DESCRIPTION =
  'core service tool for agent runs (exempt from the tools allowlist)';
const CORE_SERVICE_SOURCE = 'pack:core';
const DEFERRED_DESCRIPTION =
  'deferred tool for this deployment; call load_tools with the exact name before calling it';
const EMPTY_NOTE =
  "no tools match these filters; call tools_catalog() without filters, or use load_tools for this run's view";

interface CatalogQuery {
  scope: CatalogScope;
  agentId: string;
  query: string;
  exposure: ExposureFilter;
  state: StateFilter;
  source: string;
  group: string;
  detail: boolean;
  limit: number;
  offset: number;
}
interface CatalogFilters {
  query?: string;
  exposure?: ExposureFilter;
  state?: StateFilter;
  source?: string;
  group?: string;
}
interface CatalogVerification {
  unverifiedTools: string[];
  deadRefs: AgentDeadRef[];
}
interface CatalogRow {
  name: string;
  description?: string;
  sideEffect?: SideEffect;
  operations?: string[];
  exposure?: ToolExposure | null;
  source?: string;
  state?: ToolState;
  group?: string;
  gate?: 'allow' | 'ask' | 'deny';
}
interface ToolsCatalogResponse {
  scope: CatalogScope;
  agentId?: string;
  filters: CatalogFilters;
  count: number;
  total: number;
  offset: number;
  tools: CatalogRow[] | string[];
  nextOffset?: number;
  note?: string;
  verification?: CatalogVerification;
}
type Validated<T> = { value: T } | { error: string };
function catalogRow(info: PackToolInfo): CatalogRow {
  const operations = info.operations ?? [];
  return {
    name: info.name,
    description: info.description,
    ...(info.sideEffect !== undefined ? { sideEffect: info.sideEffect } : {}),
    ...(operations.length > 0 ? { operations } : {}),
    ...(info.exposure !== undefined ? { exposure: info.exposure } : {}),
    ...(info.source !== undefined ? { source: info.source } : {}),
    ...(info.state !== undefined ? { state: info.state } : {}),
    ...(info.group !== undefined ? { group: info.group } : {}),
  };
}
function grantRow(grant: AgentGrant): CatalogRow {
  return {
    name: grant.name,
    exposure: grant.exposure,
    state: grant.state,
    source: grant.source,
    gate: grant.gate,
    ...(grant.group !== undefined ? { group: grant.group } : {}),
  };
}
function matchesFilters(row: CatalogRow, rec: CatalogQuery): boolean {
  const haystack = `${row.name} ${row.description ?? ''}`.toLowerCase();
  const hasExposure = row.exposure !== undefined && row.exposure !== null;
  const exposureOk =
    rec.exposure === 'all' ||
    (rec.exposure === 'none' ? !hasExposure : row.exposure === rec.exposure);
  return (
    exposureOk &&
    (rec.query === '' || haystack.includes(rec.query)) &&
    (rec.state === 'all' || row.state === rec.state) &&
    (rec.source === '' || row.source === rec.source) &&
    (rec.group === '' || row.group === rec.group)
  );
}
function pushDeferredRows(rows: Map<string, CatalogRow>, group: PackInventoryGroup): void {
  const disabled = new Set((group.disabledTools ?? []).map((entry) => entry.name));
  for (const name of group.deferred ?? []) {
    if (!rows.has(name) && !disabled.has(name)) {
      rows.set(name, {
        name,
        description: DEFERRED_DESCRIPTION,
        exposure: 'deferred',
        source: group.source,
        state: 'granted-deferred',
      });
    }
  }
}
function catalogRows(groups: PackInventoryGroup[]): CatalogRow[] {
  const rows = new Map<string, CatalogRow>();
  for (const group of groups) {
    if (group.availability !== 'enabled') {
      continue;
    }
    for (const entry of group.tools) {
      if (!rows.has(entry.name)) {
        rows.set(entry.name, catalogRow(entry));
      }
    }
    pushDeferredRows(rows, group);
  }
  for (const name of CORE_SERVICE_TOOLS) {
    if (!rows.has(name)) {
      rows.set(name, {
        name,
        description: CORE_SERVICE_DESCRIPTION,
        exposure: 'direct',
        source: CORE_SERVICE_SOURCE,
        state: 'available',
      });
    }
  }
  return [...rows.values()];
}

function parseEnum<T>(value: unknown, fallback: T, set: readonly T[], field: string): Validated<T> {
  if (value === undefined) {
    return { value: fallback };
  }
  return (set as readonly unknown[]).includes(value)
    ? { value: value as T }
    : { error: `invalid ${field} ${JSON.stringify(value)}; valid: ${set.join(', ')}` };
}
function parseTrimmed(value: unknown, field: string): Validated<string | undefined> {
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
function parseWindow(raw: Record<string, unknown>): Validated<{ limit: number; offset: number }> {
  const limit = raw.limit ?? DEFAULT_CATALOG_LIMIT;
  const offset = raw.offset ?? 0;
  if (!isIntegerInRange(limit, 1, MAX_CATALOG_LIMIT)) {
    return { error: listing.limitError(MAX_CATALOG_LIMIT) };
  }
  if (!isIntegerInRange(offset, 0, Number.MAX_SAFE_INTEGER)) {
    return { error: 'offset must be an integer 0 or greater' };
  }
  return { value: { limit, offset } };
}
function parseInput(raw: Record<string, unknown>): Validated<CatalogQuery> {
  const scope = parseEnum(raw.scope, 'deployment' as CatalogScope, CATALOG_SCOPES, 'scope');
  if ('error' in scope) {
    return scope;
  }
  const agentId = parseTrimmed(raw.agentId, 'agentId');
  if ('error' in agentId) {
    return agentId;
  }
  if (agentId.value !== undefined && scope.value !== 'agent') {
    return { error: 'agentId is only valid with scope:"agent"' };
  }
  const exposure = parseEnum(raw.exposure, 'all' as ExposureFilter, EXPOSURE_FILTERS, 'exposure');
  if ('error' in exposure) {
    return exposure;
  }
  const state = parseEnum(raw.state, 'all' as StateFilter, STATE_FILTERS, 'state');
  if ('error' in state) {
    return state;
  }
  const filters = { query: '', source: '', group: '' };
  for (const field of ['query', 'source', 'group'] as const) {
    const value = parseTrimmed(raw[field], field);
    if ('error' in value) {
      return value;
    }
    const text = value.value ?? '';
    filters[field] = field === 'query' ? text.toLowerCase() : text;
  }
  const window = parseWindow(raw);
  if ('error' in window) {
    return window;
  }
  return {
    value: {
      scope: scope.value,
      agentId: agentId.value ?? '',
      exposure: exposure.value,
      state: state.value,
      detail: raw.detail === true,
      ...filters,
      ...window.value,
    },
  };
}
function pageNote(page: { count: number; total: number; nextOffset?: number }): string | undefined {
  if (page.total === 0) {
    return EMPTY_NOTE;
  }
  if (page.nextOffset !== undefined) {
    return `showing ${page.count} of ${page.total}; continue with offset=${page.nextOffset} or narrow with query/exposure/state/source/group`;
  }
  return page.total > page.count
    ? `showing ${page.count} of ${page.total}; this is the last page`
    : undefined;
}
function pageCatalog(
  rows: CatalogRow[],
  rec: CatalogQuery,
  extras?: { agentId: string; verification: CatalogVerification },
): ToolsCatalogResponse | { error: string } {
  const matched = rows
    .filter((row) => matchesFilters(row, rec))
    .sort((a, b) => (a.name < b.name ? -1 : 1));
  if (matched.length > 0 && rec.offset >= matched.length) {
    return { error: listing.offsetBeyondError(matched.length, rec.offset, 'filters') };
  }
  const opts = { offset: rec.offset, limit: rec.limit, budget: DEFAULT_TOOL_OUTPUT_MAX_CHARS };
  const names = matched.map((row) => row.name);
  const page = rec.detail
    ? listing.buildBudgetedPage(matched, opts)
    : listing.buildBudgetedPage(names, opts);
  const note = pageNote(page);
  return {
    scope: rec.scope,
    ...(extras !== undefined ? { agentId: extras.agentId, verification: extras.verification } : {}),
    filters: {
      ...(rec.query !== '' ? { query: rec.query } : {}),
      ...(rec.exposure !== 'all' ? { exposure: rec.exposure } : {}),
      ...(rec.state !== 'all' ? { state: rec.state } : {}),
      ...(rec.source !== '' ? { source: rec.source } : {}),
      ...(rec.group !== '' ? { group: rec.group } : {}),
    },
    count: page.count,
    total: page.total,
    offset: page.offset,
    tools: page.rows,
    ...(page.nextOffset !== undefined ? { nextOffset: page.nextOffset } : {}),
    ...(note !== undefined ? { note } : {}),
  };
}
async function agentView(
  deps: CreateAgentsToolsParams,
  ctx: { agentId?: string },
  rec: CatalogQuery,
): Promise<ToolsCatalogResponse | { error: string }> {
  const getDetails = deps.agents.getDetails;
  if (getDetails === undefined) {
    return { error: 'this host does not provide per-agent details; use scope "deployment"' };
  }
  const scope = scopeFor(deps, ctx);
  const agentId = (rec.agentId || scope.agentId || '').trim();
  if (agentId.length === 0) {
    return { error: 'agentId must be a non-empty string; pass agentId or call from an agent run' };
  }
  const details = await getDetails.call(deps.agents, scope, agentId);
  if (details === null) {
    return { error: `agent "${agentId}" not found; call agents_list for exact ids` };
  }
  const rows = details.grants.map(grantRow);
  return pageCatalog(rows, rec, { agentId, verification: details.verification });
}

export function createToolsCatalogTool(deps: CreateAgentsToolsParams): ToolDefinition {
  return tool('tools_catalog', {
    group: 'agents',
    operations: ['agents'],
    sideEffect: 'read',
    description:
      'Exact tool names to pass as tools on agents_create and agents_create_subagent; to change an existing agent, pass the names through agent_change_set { agentId, changes: { tools: [...] }, reason }. scope "deployment" (default) is the platform view: what this deployment wires up plus the core service tools every agent run gets. scope "agent" is one agent\'s configured default-mode snapshot from the same source as agents_get (agentId defaults to you): rows are its grants { name, exposure, state, source, gate, group? } with no description, plus verification { unverifiedTools, deadRefs }; it is stored configuration, not your current run. The loadable set of the current run comes from load_tools, not this tool. Default: { tools: [names] }; detail: true returns rows — deployment rows { name, description, sideEffect?, operations?, exposure?, source?, state?, group? }. Filters: query keeps names or descriptions containing the substring (case-insensitive; agent rows match on name only); exposure direct|deferred|none (rows with no granted exposure in this view; run-scoped withheld rows come from load_tools)|all; state is the row state (available, granted-deferred, denied(override), mcp-unavailable, owner-disabled, not-granted, permission-denied, runtime-unavailable, misconfigured) or all; source and group are exact row values. Paginated: { scope, filters, count, total, offset, tools, nextOffset?, note? } — follow nextOffset to exhaust the list; limit defaults to 100 (max 500). An unknown name on create or agent_change_set fails with the nearest matches. Prefer the 2-5 names a role actually needs; unused tools cost tokens every step. Workflow tools (pack:workflows, group workflows) are listed here like any pack: grant only workflow_* names (and the workflow-authoring skill) to agents that author or operate workflows; workflow agent steps never receive workflow/orchestration/delegation tools or the agents group (WORKFLOW_STEP_TOOL_POLICY) even if granted in tools.',
    input: {
      type: 'object',
      properties: {
        scope: { type: 'string', description: 'platform or agent view' },
        agentId: textFilter('Agent for scope "agent", defaults to you'),
        query: textFilter('Name or description substring to keep'),
        exposure: { type: 'string', description: 'none = no granted exposure in this view' },
        state: { type: 'string', description: 'Exact row state or all' },
        source: textFilter('Exact row source, e.g. pack:files'),
        group: textFilter('Exact tool group'),
        detail: { type: 'boolean', description: 'Full rows instead of names' },
        limit: { type: 'integer', description: 'Page size' },
        offset: { type: 'integer', description: 'First matched row of this page' },
      },
    },
    execute: (raw, ctx) =>
      runGuard(async () => {
        const parsed = parseInput((raw ?? {}) as Record<string, unknown>);
        if ('error' in parsed) {
          return parsed;
        }
        if (parsed.value.scope === 'agent') {
          return await agentView(deps, ctx, parsed.value);
        }
        if (deps.agents.packInventory === undefined) {
          return { error: 'the tool catalog is not available in this deployment' };
        }
        return pageCatalog(catalogRows(await deps.agents.packInventory()), parsed.value);
      }),
  });
}
