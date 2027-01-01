import type { JsonSchema } from '../../domain/json-schema.ts';
import type { AgentCatalogDetails } from '../../ports/agents-catalog.ts';
import {
  GRANTS_EXPOSURES,
  GRANTS_SORTS,
  GRANTS_SOURCES,
  GRANTS_STATES,
  type GrantsQuery,
  hasGrantsParams,
  MAX_GRANTS_LIMIT,
  pageGrants,
  parseGrantsQuery,
} from './agents-get-grants.ts';
import type { CreateAgentsToolsParams } from './create-agents-tools.ts';
import { scopeFor } from './scope-for.ts';

const DETAIL_SECTIONS = [
  'identity',
  'instructions',
  'budget',
  'permissions',
  'guards',
  'skills',
  'tools',
  'modes',
  'exposure',
  'sources',
  'grants',
  'verification',
] as const;
type DetailSection = (typeof DETAIL_SECTIONS)[number];

interface ParsedDetailsInput {
  sections?: DetailSection[];
  grantsParamsPresent: boolean;
  grants: GrantsQuery;
}

function parseSections(value: unknown): { sections?: DetailSection[] } | { error: string } {
  if (value === undefined) {
    return {};
  }
  if (!Array.isArray(value)) {
    return { error: `sections must be an array of: ${DETAIL_SECTIONS.join(', ')}` };
  }
  const sections: DetailSection[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string' || !(DETAIL_SECTIONS as readonly string[]).includes(entry)) {
      return {
        error: `invalid sections value ${JSON.stringify(entry)}; valid: ${DETAIL_SECTIONS.join(', ')}`,
      };
    }
    if (!sections.includes(entry as DetailSection)) {
      sections.push(entry as DetailSection);
    }
  }
  return { sections };
}

function parseDetailsInput(raw: unknown): { value: ParsedDetailsInput } | { error: string } {
  const input = (raw ?? {}) as Record<string, unknown>;
  const sections = parseSections(input.sections);
  if ('error' in sections) {
    return sections;
  }
  const grants = parseGrantsQuery(input);
  if ('error' in grants) {
    return grants;
  }
  return {
    value: {
      ...(sections.sections === undefined ? {} : { sections: sections.sections }),
      grantsParamsPresent: hasGrantsParams(input),
      grants: grants.value,
    },
  };
}

function assignSection(
  out: Record<string, unknown>,
  details: AgentCatalogDetails,
  section: DetailSection,
): void {
  switch (section) {
    case 'identity':
      out.id = details.id;
      out.name = details.name;
      out.role = details.role;
      out.level = details.level;
      out.parentId = details.parentId;
      out.status = details.status;
      out.owner = details.owner;
      return;
    case 'instructions':
      out.instructions = details.instructions;
      return;
    case 'budget':
      out.budget = details.budget;
      return;
    case 'permissions':
      out.permissions = details.permissions;
      return;
    case 'guards':
      out.guards = details.guards ?? [];
      return;
    case 'skills':
      out.skills = details.skills;
      return;
    case 'tools':
      out.tools = details.tools;
      return;
    case 'modes':
      out.modeId = details.modeId;
      out.mode = details.mode;
      return;
    case 'exposure':
      out.exposure = details.exposure;
      return;
    case 'sources':
      out.sharedSourcePaths = details.sharedSourcePaths;
      out.sourceLevels = details.sourceLevels;
      if (details.sourcesPathUnavailable !== undefined) {
        out.sourcesPathUnavailable = details.sourcesPathUnavailable;
      }
      return;
    case 'verification':
      out.verification = details.verification;
      return;
    case 'grants':
      return;
  }
}

function applyGrants(
  out: Record<string, unknown>,
  details: AgentCatalogDetails,
  query: GrantsQuery,
): void {
  const page = pageGrants(details.grants, query);
  out.grants = page.grants;
  out.grantsTotal = page.total;
  out.grantsCount = page.count;
  out.grantsOffset = page.offset;
  out.grantsLimit = page.limit;
  if (page.nextOffset !== undefined) {
    out.grantsNextOffset = page.nextOffset;
  }
}

function nonEmptyString(value: unknown, label: string): { value: string } | { error: string } {
  if (typeof value !== 'string' || value.trim() === '') {
    return { error: `${label} must be a non-empty string` };
  }
  return { value: value.trim() };
}

export async function readAgentDetails(
  deps: CreateAgentsToolsParams,
  raw: unknown,
  ctx: { agentId?: string },
): Promise<unknown> {
  const getDetails = deps.agents.getDetails;
  if (!getDetails) {
    return { error: 'agents_get is not available in this host' };
  }
  const input = (raw ?? {}) as { agentId?: unknown };
  const scope = scopeFor(deps, ctx);
  const requested = input.agentId === undefined ? scope.agentId : input.agentId;
  const agentId = nonEmptyString(requested, 'agentId');
  if ('error' in agentId) {
    return agentId;
  }
  const parsed = parseDetailsInput(raw);
  if ('error' in parsed) {
    return parsed;
  }
  const details = await getDetails.call(deps.agents, scope, agentId.value);
  if (details === null) {
    return { error: `unknown agent target "${agentId.value}"` };
  }
  if (parsed.value.sections === undefined && !parsed.value.grantsParamsPresent) {
    return details;
  }
  const out: Record<string, unknown> = {};
  if (parsed.value.sections === undefined) {
    Object.assign(out, details);
    applyGrants(out, details, parsed.value.grants);
    return out;
  }
  for (const section of parsed.value.sections) {
    assignSection(out, details, section);
  }
  if (parsed.value.sections.includes('grants')) {
    applyGrants(out, details, parsed.value.grants);
  }
  return out;
}

export function agentsGetInputSchema(): JsonSchema {
  return {
    type: 'object',
    properties: {
      agentId: {
        type: 'string',
        description: 'Optional target agent; defaults to the calling agent',
      },
      sections: {
        type: 'array',
        items: { type: 'string', enum: [...DETAIL_SECTIONS] },
        description:
          'Return only the selected sections (strict: no unrequested fields); omit for the full details object',
      },
      grantsQuery: {
        type: 'string',
        description: 'Keep grants whose name contains this substring (case-insensitive)',
      },
      grantsState: {
        type: 'string',
        enum: [...GRANTS_STATES],
        description: 'Exact grant state, or all',
      },
      grantsExposure: {
        type: 'string',
        enum: [...GRANTS_EXPOSURES],
        description:
          'Granted exposure filter; none = grants without granted exposure, all = every grant',
      },
      grantsSource: {
        type: 'string',
        enum: [...GRANTS_SOURCES],
        description: 'Exact grant source, or all',
      },
      grantsGroup: {
        type: 'string',
        description: 'Exact grant group value',
      },
      grantsSort: {
        type: 'string',
        enum: [...GRANTS_SORTS],
        description: 'Grant sort key (default name)',
      },
      grantsLimit: {
        type: 'integer',
        minimum: 1,
        maximum: MAX_GRANTS_LIMIT,
        description: 'Maximum grants per page (1..500, default 100)',
      },
      grantsOffset: {
        type: 'integer',
        minimum: 0,
        description: 'First matched grant index (default 0)',
      },
    },
  };
}
