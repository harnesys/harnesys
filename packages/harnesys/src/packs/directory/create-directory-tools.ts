import type { ActorKind } from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  DirectoryChartQuery,
  DirectoryListQuery,
  DirectoryPort,
} from '../../ports/org-directory.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';

export interface CreateDirectoryToolsParams {
  directory: DirectoryPort;
  resolveScope: () => CapabilityScope;
}

export const DIRECTORY_ACTIONS = ['directory', 'unit', 'chart'] as const;
export type DirectoryAction = (typeof DIRECTORY_ACTIONS)[number];

interface OrgDirectoryToolInput {
  action?: unknown;
  query?: string;
  kind?: ActorKind;
  departmentId?: string;
  includeDelegates?: boolean;
}

async function runGuard<T>(fn: () => Promise<T>): Promise<
  | T
  | {
      error: string;
    }
> {
  try {
    return await fn();
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

function invalidActionError(action: unknown): string {
  return `unknown action: ${JSON.stringify(action)}; valid actions: ${DIRECTORY_ACTIONS.join(', ')}. Use action "directory" to list people, agents and units, "unit" with departmentId to read one unit, or "chart" to read the unit tree.`;
}

function hasAction(value: unknown): value is DirectoryAction {
  return typeof value === 'string' && (DIRECTORY_ACTIONS as readonly unknown[]).includes(value);
}

function listQueryOf(input: OrgDirectoryToolInput): DirectoryListQuery {
  const query: DirectoryListQuery = {};
  if (input.query !== undefined) {
    query.query = input.query;
  }
  if (input.kind !== undefined) {
    query.kind = input.kind;
  }
  if (input.departmentId !== undefined) {
    query.departmentId = input.departmentId;
  }
  if (input.includeDelegates !== undefined) {
    query.includeDelegates = input.includeDelegates;
  }
  return query;
}

function chartQueryOf(input: OrgDirectoryToolInput): DirectoryChartQuery {
  const query: DirectoryChartQuery = {};
  if (input.departmentId !== undefined) {
    query.departmentId = input.departmentId;
  }
  if (input.includeDelegates !== undefined) {
    query.includeDelegates = input.includeDelegates;
  }
  return query;
}

async function executeDirectory(
  deps: CreateDirectoryToolsParams,
  input: OrgDirectoryToolInput,
): Promise<unknown> {
  const action = input.action ?? 'directory';
  if (!hasAction(action)) {
    return { error: invalidActionError(action) };
  }
  if (action === 'unit') {
    if (typeof input.departmentId !== 'string' || input.departmentId.trim() === '') {
      return {
        error:
          'action "unit" requires departmentId (a unit id from org_directory with action "directory"); call org_directory with action "directory" to list units, then retry with a valid departmentId.',
      };
    }
    return await deps.directory.getUnit(deps.resolveScope(), input.departmentId);
  }
  if (action === 'chart') {
    return await deps.directory.chart(deps.resolveScope(), chartQueryOf(input));
  }
  return await deps.directory.list(deps.resolveScope(), listQueryOf(input));
}

export function createDirectoryTools(deps: CreateDirectoryToolsParams): ToolDefinition[] {
  return [
    tool('org_directory', {
      group: 'directory',
      description:
        'Read the organization directory by action. action "directory" (default) lists people, agents and units: max 100 actors, 200 units; narrow with query or departmentId when truncated is true. Actor rows: units (role, primary flag), status, presence (online/offline for active people; null for agents, inactive/departed people, or when this runtime cannot observe live presence), lastSeenAt (ISO of the last online/offline transition for people; null if never seen), owner (agents only), ownerActorId (configured owner id even if the owner record is missing), agentId (agents), openAssignments (live open issue count; 0 = none, null = counting unavailable). ownerHealth and warnings cover missing or broken agent owners org-wide, not just this page. action "unit" reads one unit by departmentId: unit details, its lead, members with role, primary flag, presence and lastSeenAt, and the parent chain (immediate parent first, up to the root); helper agents created by other agents (delegates) are excluded from members, a missing or departed lead returns an actionable warning, and an unknown departmentId returns an actionable error. action "chart" reads the organization chart as a unit tree: nodes are sorted by name and carry the unit lead (agentId for agents), memberCount, agentCount (active listed agents) and agentsWithoutOwner (active listed agents with no configured owner; delegates never counted); max 200 units, depth 20, truncated=true when units are omitted, totalUnits = units in scope.',
      operations: ['read'],
      sideEffect: 'read',
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...DIRECTORY_ACTIONS],
            default: 'directory',
            description:
              'directory = list people, agents and units (default); unit = read one unit by departmentId; chart = read the unit tree.',
          },
          query: {
            type: 'string',
            description:
              'directory only. Case-insensitive match on actor display name, handle or unit name.',
          },
          kind: {
            type: 'string',
            enum: ['user', 'agent'],
            description: 'directory only. People or agents only; units unaffected.',
          },
          departmentId: {
            type: 'string',
            description:
              'directory: limits actors and units to that subtree. unit: required unit id (from action "directory"). chart: returns that unit as the chart root with its subtree; omit for the parentless root units.',
          },
          includeDelegates: {
            type: 'boolean',
            description:
              'directory: include helper agents created by other agents (listed=false) in actor rows. chart: count them in agentCount. Default false.',
          },
        },
        required: [],
      },
      execute: async (raw) =>
        runGuard(async () => executeDirectory(deps, (raw ?? {}) as OrgDirectoryToolInput)),
    }),
  ];
}
