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

type DirectoryToolInput = DirectoryListQuery;

type OrgChartToolInput = DirectoryChartQuery;

interface UnitGetToolInput {
  departmentId: string;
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

export function createDirectoryTools(deps: CreateDirectoryToolsParams): ToolDefinition[] {
  return [
    tool('org_directory', {
      group: 'directory',
      description:
        'Read the organization directory: people, agents and units. Max 100 actors, 200 units; narrow with query or departmentId when truncated is true. Actor rows: units (role, primary flag), status, presence (online/offline for active people; null for agents, inactive/departed people, or when this runtime cannot observe live presence), lastSeenAt (ISO of the last online/offline transition for people; null if never seen), owner (agents only), ownerActorId (configured owner id even if the owner record is missing), agentId (agents), openAssignments (live open issue count; 0 = none, null = counting unavailable). ownerHealth and warnings cover missing or broken agent owners org-wide, not just this page.',
      operations: ['read'],
      sideEffect: 'read',
      input: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Case-insensitive match on actor display name, handle or unit name.',
          },
          kind: {
            type: 'string',
            enum: ['user', 'agent'],
            description: 'People or agents only; units unaffected.',
          },
          departmentId: {
            type: 'string',
            description: 'Limits actors and units to that subtree.',
          },
          includeDelegates: {
            type: 'boolean',
            description:
              'Include helper agents created by other agents (listed=false). Default false.',
          },
        },
        required: [],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const input = (raw ?? {}) as DirectoryToolInput;
          return await deps.directory.list(deps.resolveScope(), input);
        }),
    }),
    tool('org_unit_get', {
      group: 'directory',
      description:
        'Read one unit by departmentId (from org_directory): unit details, its lead, members with role, primary flag, presence and lastSeenAt, and the parent chain (immediate parent first, up to the root). Helper agents created by other agents (delegates) are excluded from members; a missing lead or a departed lead returns an actionable warning. An unknown departmentId returns an actionable error.',
      operations: ['read'],
      sideEffect: 'read',
      input: {
        type: 'object',
        properties: {
          departmentId: {
            type: 'string',
            description: 'Unit id from org_directory.',
          },
        },
        required: ['departmentId'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const input = raw as UnitGetToolInput;
          return await deps.directory.getUnit(deps.resolveScope(), input.departmentId);
        }),
    }),
    tool('org_chart', {
      group: 'directory',
      description:
        'Read the organization chart as a unit tree. Nodes are sorted by name and carry the unit lead (agentId for agents), memberCount, agentCount (active listed agents) and agentsWithoutOwner (active listed agents with no configured owner; delegates never counted). Max 200 units, depth 20; truncated=true when units are omitted. totalUnits = units in scope.',
      operations: ['read'],
      sideEffect: 'read',
      input: {
        type: 'object',
        properties: {
          departmentId: {
            type: 'string',
            description:
              'Unit id from org_directory; returns that unit as the chart root with its subtree. Omit for the parentless root units.',
          },
          includeDelegates: {
            type: 'boolean',
            description:
              'Count helper agents created by other agents (listed=false) in agentCount. Default false.',
          },
        },
        required: [],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const input = (raw ?? {}) as OrgChartToolInput;
          return await deps.directory.chart(deps.resolveScope(), input);
        }),
    }),
  ];
}
