import { MAX_BATCH } from '../../constants.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import { resolveToolAlias } from '../tool-aliases.ts';
import type { CapabilityBoundaries, ToolAvailability } from '../tool-availability.ts';
import { toolAvailabilityOf } from '../tool-availability.ts';
import { nearestToolNames } from '../tool-name-suggest.ts';

export interface LoadToolsOpts {
  discover?: (name: string) => ToolDefinition | undefined;
  boundaries?: CapabilityBoundaries;
}

interface DeferredToolListing {
  name: string;
  description: string;
}

type UnavailableName = Extract<
  ToolAvailability,
  'owner-disabled' | 'not-granted' | 'runtime-unavailable' | 'permission-denied' | 'deferred'
>;
type UnavailableListing = Partial<Record<UnavailableName, string[]>>;

const UNAVAILABLE_HINT =
  'Each unavailable name carries its cause: owner-disabled and not-granted are owner decisions; runtime-unavailable is a host/fleet limitation; permission-denied is policy; deferred tools must be loaded by exact name. Do not report them as bugs, retry, or work around them.';

function deferredToolsOf(registry: Map<string, ToolDefinition>): DeferredToolListing[] {
  return [...registry.values()]
    .filter((def) => def.exposure === 'deferred')
    .map((def) => ({ name: def.name, description: def.description }));
}

function isUnavailableName(value: ToolAvailability | undefined): value is UnavailableName {
  return (
    value === 'owner-disabled' ||
    value === 'not-granted' ||
    value === 'runtime-unavailable' ||
    value === 'permission-denied' ||
    value === 'deferred'
  );
}

export function createLoadToolsTool(
  registry: Map<string, ToolDefinition>,
  opts: LoadToolsOpts = {},
): ToolDefinition {
  const discover = opts.discover;
  const boundaries = opts.boundaries;
  return tool('load_tools', {
    description:
      'Load tool schemas by exact name. Deferred tools are not callable until loaded: pass their names to load_tools, then call them normally. Call load_tools with no names to list every deferred tool for this run; unknown names return the nearest registered matches, while names withheld by the owner, host, or permission policy are reported with their cause.',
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
            'Exact tool names to load. Omit or pass an empty array to list every deferred tool.',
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
      const unavailable: UnavailableListing = {};
      const suggestions: Record<string, string[]> = {};
      const tools: {
        name: string;
        description: string;
        input: unknown;
      }[] = [];
      for (const name of requested) {
        const alias = resolveToolAlias(name);
        let def = registry.get(name) ?? registry.get(alias);
        if (def === undefined && discover !== undefined) {
          def = discover(name) ?? discover(alias);
          if (def !== undefined) {
            registry.set(def.name, def);
          }
        }
        if (!def) {
          const availability = toolAvailabilityOf(boundaries, name);
          if (isUnavailableName(availability)) {
            const names = unavailable[availability] ?? [];
            names.push(name);
            unavailable[availability] = names;
            continue;
          }
          unknown.push(name);
          const nearest = nearestToolNames(name, registry.keys());
          if (nearest.length > 0) {
            suggestions[name] = nearest;
          }
          continue;
        }
        loaded.push(def.name);
        tools.push({ name: def.name, description: def.description, input: def.input });
      }
      return {
        loaded,
        unknown,
        ...(Object.keys(unavailable).length > 0 ? { unavailable } : {}),
        ...(Object.keys(suggestions).length > 0 ? { suggestions } : {}),
        ...(unknown.length > 0 || Object.keys(unavailable).length > 0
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
