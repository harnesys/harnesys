import { MAX_BATCH } from '../../constants.ts';
import type { ToolDefinition, ToolState } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import { resolveToolAlias } from '../tool-aliases.ts';
import type { CapabilityBoundaries, ToolAvailability } from '../tool-availability.ts';
import { toolAvailabilityOf, toolAvailabilityReason } from '../tool-availability.ts';
import { nearestToolNames } from '../tool-name-suggest.ts';

export interface LoadToolsOpts {
  discover?: (name: string) => ToolDefinition | undefined;
  boundaries?: CapabilityBoundaries;
}

interface DeferredToolListing {
  name: string;
  description: string;
  state: ToolState;
  source?: string;
}

const GROUP_PREFIX = 'group:';

const WITHHELD_AVAILABILITIES: readonly ToolAvailability[] = [
  'owner-disabled',
  'not-granted',
  'runtime-unavailable',
  'permission-denied',
  'deferred',
];

const UNAVAILABLE_HINT =
  'Names listed as unavailable are withheld for this run by an owner, host, or permission decision; unavailableReasons names the exact cause. Do not report them as bugs, retry, or work around them.';

function deferredToolsOf(registry: Map<string, ToolDefinition>): DeferredToolListing[] {
  return [...registry.values()]
    .filter((def) => def.exposure === 'deferred')
    .map((def) => ({
      name: def.name,
      description: def.description,
      state: 'granted-deferred',
      ...(def.source !== undefined ? { source: def.source } : {}),
    }));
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

export function createLoadToolsTool(
  registry: Map<string, ToolDefinition>,
  opts: LoadToolsOpts = {},
): ToolDefinition {
  const discover = opts.discover;
  const boundaries = opts.boundaries;
  return tool('load_tools', {
    description:
      'Load tool schemas by exact name or group alias. Deferred tools are not callable until loaded: pass their names to load_tools, then call them normally. Pass group:<name> (for example group:org-admin) to load every tool in that group. Call load_tools with no names to list every deferred tool for this run with its state and source; unknown names and groups return the nearest registered matches, while names withheld for this run come back in unavailable.',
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
            'Exact tool names or group:<name> aliases to load. Omit or pass an empty array to list every deferred tool.',
        },
      },
    },
    execute(input) {
      const parsed = (input ?? {}) as {
        names?: string[];
      };
      const requested = parsed.names ?? [];
      if (requested.length === 0) {
        const deferred = deferredToolsOf(registry);
        return { deferred, count: deferred.length };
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
            unavailableReasons[request] = toolAvailabilityReason(availability);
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
