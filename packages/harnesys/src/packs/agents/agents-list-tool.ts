import type { AgentDefinition, AgentModelRef } from '../../domain/agent-definition.ts';
import { primaryModelRefOfGraph } from '../../domain/agent-graph-model.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  AgentCatalogModel,
  AgentCatalogSummary,
  AgentsCatalogPort,
} from '../../ports/agents-catalog.ts';
import { type ToolContext, type ToolDefinition, tool } from '../../ports/tools.ts';
import {
  AGENTS_LIST_SCOPES,
  type AgentsListInput,
  agentListScope,
  partitionAgentRows,
  selectedAgentRows,
} from './agents-list-scope.ts';
import { runGuard } from './run-guard.ts';
import { scopeFor } from './scope-for.ts';

export interface AgentListEntryInput {
  deps: { agents: AgentsCatalogPort };
  scope: CapabilityScope;
  row: AgentCatalogSummary;
  parentNames: Map<string, string>;
  withInstructions: boolean;
  prefetched: AgentDefinition | null | undefined;
}

export interface AgentsListToolDeps {
  agents: AgentsCatalogPort;
  resolveScope: () => CapabilityScope;
}

interface AgentsListToolInput extends AgentsListInput {
  compact?: boolean;
  limit?: number;
  offset?: number;
}

const AGENTS_LIST_DEFAULT_LIMIT = 100;
const AGENTS_LIST_MAX_LIMIT = 500;

export function rowLevel(row: { plugin?: boolean; parentId?: string | null }): string {
  if (row.plugin) {
    return 'plugin';
  }
  return row.parentId ? 'delegate' : 'top';
}

export function catalogModel(model: AgentModelRef): AgentCatalogModel {
  return {
    provider: model.provider,
    model: model.model,
    ...(model.effort ? { effort: model.effort } : {}),
  };
}

function agentCapabilityFields(def: AgentDefinition | null | undefined): Record<string, unknown> {
  const primaryModel =
    def === null || def === undefined ? undefined : primaryModelRefOfGraph(def.graph);
  const enabledPlugins = Object.keys(def?.enabledPlugins ?? {}).filter(
    (name) => def?.enabledPlugins?.[name],
  );
  return {
    ...(def?.tools !== undefined ? { tools: def.tools } : {}),
    ...(def?.skills?.length ? { skills: def.skills } : {}),
    ...(def?.mcpServers?.length ? { mcpServers: def.mcpServers } : {}),
    ...(def?.hooks?.length ? { hooks: def.hooks } : {}),
    ...(def?.disallowedTools?.length ? { disallowedTools: def.disallowedTools } : {}),
    ...(enabledPlugins.length > 0 ? { enabledPlugins } : {}),
    ...(def?.budget !== undefined ? { budget: def.budget } : {}),
    ...(def?.permissions !== undefined ? { permissions: def.permissions } : {}),
    ...(def?.guards !== undefined && def.guards.length > 0 ? { guards: def.guards } : {}),
    ...(primaryModel ? { model: catalogModel(primaryModel) } : {}),
  };
}

export async function agentListEntry(input: AgentListEntryInput): Promise<Record<string, unknown>> {
  const { deps, scope, row, parentNames, withInstructions, prefetched } = input;
  const def = prefetched !== undefined ? prefetched : await deps.agents.get(scope, row.id);
  return {
    id: row.id,
    name: row.name,
    role: row.role,
    ...(withInstructions ? { instructions: row.instructions } : {}),
    ...agentCapabilityFields(def),
    ...(row.color !== undefined ? { color: row.color } : {}),
    ...(row.avatarMode !== undefined ? { avatarMode: row.avatarMode } : {}),
    ...(row.avatarEmoji !== undefined ? { avatarEmoji: row.avatarEmoji } : {}),
    level: rowLevel(row),
    ...(row.parentId ? { parent: parentNames.get(row.parentId) ?? row.parentId } : {}),
  };
}

function agentCompactEntry(
  row: AgentCatalogSummary,
  parentNames: Map<string, string>,
): Record<string, unknown> {
  return {
    id: row.id,
    name: row.name,
    role: row.role,
    level: rowLevel(row),
    ...(row.parentId ? { parent: parentNames.get(row.parentId) ?? row.parentId } : {}),
    ...(row.color !== undefined ? { color: row.color } : {}),
    ...(row.avatarMode !== undefined ? { avatarMode: row.avatarMode } : {}),
    ...(row.avatarEmoji !== undefined ? { avatarEmoji: row.avatarEmoji } : {}),
  };
}

function agentListFilter(input: AgentsListToolInput): { role?: string; name?: string } | undefined {
  if (input.role === undefined && input.name === undefined) {
    return undefined;
  }
  return { role: input.role, name: input.name };
}

function pageWindow<T>(
  rows: T[],
  offset: number,
  limit: number,
): {
  pageRows: T[];
  count: number;
  total: number;
  offset: number;
  limit: number;
  nextOffset?: number;
} {
  const pageRows = rows.slice(offset, offset + limit);
  const nextOffset = offset + pageRows.length < rows.length ? offset + pageRows.length : undefined;
  return {
    pageRows,
    count: pageRows.length,
    total: rows.length,
    offset,
    limit,
    ...(nextOffset === undefined ? {} : { nextOffset }),
  };
}

async function agentListEntries(input: {
  deps: AgentsListToolDeps;
  scope: CapabilityScope;
  pageRows: AgentCatalogSummary[];
  parentNames: Map<string, string>;
  withInstructions: boolean;
  compact: boolean;
}): Promise<Array<Record<string, unknown>>> {
  const { deps, scope, pageRows, parentNames, withInstructions, compact } = input;
  if (compact) {
    return pageRows.map((row) => agentCompactEntry(row, parentNames));
  }
  const definitions =
    pageRows.length > 0 && deps.agents.listDefinitions !== undefined
      ? new Map(
          (await deps.agents.listDefinitions(scope)).map((item) => [item.id, item.definition]),
        )
      : undefined;
  return await Promise.all(
    pageRows.map((row) =>
      agentListEntry({
        deps,
        scope,
        row,
        parentNames,
        withInstructions,
        prefetched: definitions === undefined ? undefined : (definitions.get(row.id) ?? null),
      }),
    ),
  );
}

function regroupAgentEntries(
  grouped: Record<string, AgentCatalogSummary[]>,
  pageRows: AgentCatalogSummary[],
  entries: Array<Record<string, unknown>>,
): Record<string, unknown> {
  const pageIds = new Set(pageRows.map((row) => row.id));
  const entriesById = new Map(entries.map((entry) => [entry.id as string, entry]));
  const pick = (rows: AgentCatalogSummary[] | undefined) =>
    (rows ?? []).filter((row) => pageIds.has(row.id)).map((row) => entriesById.get(row.id));
  const result: Record<string, unknown> = {
    agents: pick(grouped.agents),
    subagents: pick(grouped.subagents),
  };
  const otherRows = pick(grouped.otherSubagents);
  if (otherRows.length > 0) {
    result.otherSubagents = otherRows;
  }
  return result;
}

async function executeAgentsList(
  deps: AgentsListToolDeps,
  raw: unknown,
  execCtx: ToolContext,
): Promise<unknown> {
  const scope = scopeFor(deps, execCtx);
  const input = (raw ?? {}) as AgentsListToolInput;
  const selectedScope = agentListScope(input.scope);
  if (typeof selectedScope !== 'string') {
    return selectedScope;
  }
  const filter = agentListFilter(input);
  const rows = await deps.agents.list(scope, filter);
  const parentNames = new Map(rows.map((row) => [row.id, row.name]));
  const grouped = selectedAgentRows(partitionAgentRows(rows, scope.agentId), selectedScope);
  const allRows = Object.values(grouped).flat();
  const window = pageWindow(allRows, input.offset ?? 0, input.limit ?? AGENTS_LIST_DEFAULT_LIMIT);
  const compact = input.compact === true;
  const withInstructions =
    !compact && (input.verbose === true || (filter !== undefined && allRows.length === 1));
  const entries = await agentListEntries({
    deps,
    scope,
    pageRows: window.pageRows,
    parentNames,
    withInstructions,
    compact,
  });
  return {
    ...regroupAgentEntries(grouped, window.pageRows, entries),
    count: window.count,
    total: window.total,
    offset: window.offset,
    limit: window.limit,
    ...(window.nextOffset === undefined ? {} : { nextOffset: window.nextOffset }),
  };
}

export function agentsListTool(deps: AgentsListToolDeps): ToolDefinition {
  return tool('agents_list', {
    group: 'agents',
    description:
      "List agents available to you, split into top-level agents and your own subagents: returns { agents, subagents, otherSubagents?, count, total, offset, limit, nextOffset? }. Each row: {id, name, role, tools (the agent's tool allowlist), skills, mcpServers, disallowedTools, enabledPlugins, hooks?, budget?, permissions, model? (default graph node) {provider, model, effort?}, color?, avatarMode? (image|emoji|initials), avatarEmoji? (cyclops|visor|cat|orbit|capsule|sleepy|target|bunny), level top|delegate|plugin, parent?}. By default returns top-level org agents in agents and only your own subagents in subagents; subagents of other agents are never shown. scope: 'org' loads only top-level agents, 'subagents' loads only your own subagents, and 'all' additionally returns subagents of other agents under otherSubagents (explicit opt-in; has parent names). instructions are omitted unless verbose: true or a role/name filter (exact match; role is not unique) isolates one agent across the returned groups. compact: true returns only {id, name, role, level, parent?, color?, avatarMode?, avatarEmoji?} without loading full definitions and ignores verbose. Rows are flattened in group order agents → subagents → otherSubagents before pagination: limit defaults to 100 (max 500), offset defaults to 0; count is the returned page size, total is the number of matching rows before slicing, and nextOffset is present when more rows remain. permissions are read-only here: patch them via agents_manage action \"update\" (requires user approval) or the project UI; hooks too. Call it before agents_create to reuse an existing agent. Spawned children are one-shot with no interactive user: judge fit by tools/model before agents_spawn. tools_catalog shows the exact tool names before you assign them.",
    input: {
      type: 'object',
      properties: {
        role: { type: 'string', description: 'Filter by role (exact match)' },
        name: { type: 'string', description: 'Filter by name (exact match)' },
        scope: {
          type: 'string',
          enum: [...AGENTS_LIST_SCOPES],
          description:
            'Which agents to load: visible (default: top-level agents + your own subagents), org (top-level agents only), subagents (your own subagents only), all (also includes subagents of other agents under otherSubagents).',
        },
        verbose: {
          type: 'boolean',
          description: "Include each agent's full instructions text (ignored when compact: true).",
        },
        compact: {
          type: 'boolean',
          description:
            'Return light rows {id, name, role, level, parent?, color?, avatarMode?, avatarEmoji?} without instructions, tools, skills, model or other capability fields. Default false.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: AGENTS_LIST_MAX_LIMIT,
          description: `Maximum rows per page, 1..${AGENTS_LIST_MAX_LIMIT}. Default ${AGENTS_LIST_DEFAULT_LIMIT}.`,
        },
        offset: {
          type: 'integer',
          minimum: 0,
          description: 'Number of flattened rows to skip before the page. Default 0.',
        },
      },
      additionalProperties: false,
    },
    execute: async (raw, execCtx) => runGuard(async () => executeAgentsList(deps, raw, execCtx)),
  });
}
