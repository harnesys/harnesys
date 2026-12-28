import type { PackInventoryGroup } from '../ports/agents-catalog.ts';
import { PACK_PREFIX } from './capability-explain.ts';
import { CORE_SERVICE_TOOLS } from './tool-availability.ts';
import { nearestToolNames } from './tool-name-suggest.ts';

export interface ToolPackEntry {
  pack: string;
  tools: readonly string[];
}

export interface ToolPackIndex {
  owners: Map<string, string[]>;
  known: Set<string>;
}

export interface ToolPacksResolution {
  packs: Record<string, true>;
  unverified: string[];
}

export function indexToolPacks(
  entries: Iterable<ToolPackEntry>,
  hostTools?: Iterable<string>,
): ToolPackIndex {
  const owners = new Map<string, string[]>();
  const known = new Set<string>(CORE_SERVICE_TOOLS);
  for (const entry of entries) {
    for (const tool of entry.tools) {
      const bucket = owners.get(tool) ?? [];
      if (!bucket.includes(entry.pack)) {
        bucket.push(entry.pack);
      }
      owners.set(tool, bucket);
      known.add(tool);
    }
  }
  if (hostTools !== undefined) {
    for (const tool of hostTools) {
      known.add(tool);
    }
  }
  return { owners, known };
}

export function indexPackInventory(groups: Iterable<PackInventoryGroup>): ToolPackIndex {
  const entries: ToolPackEntry[] = [];
  const hostTools: string[] = [];
  for (const group of groups) {
    const pack = group.source.startsWith(PACK_PREFIX)
      ? group.source.slice(PACK_PREFIX.length)
      : undefined;
    const names = [...group.tools.map((tool) => tool.name), ...(group.deferred ?? [])];
    if (pack === undefined) {
      hostTools.push(...names);
      continue;
    }
    entries.push({ pack, tools: names });
  }
  return indexToolPacks(entries, hostTools);
}

function unknownToolError(tool: string, candidates: Iterable<string>): { error: string } {
  const suggest = nearestToolNames(tool, candidates);
  return {
    error:
      `unknown tool "${tool}": it is not provided by any wired tool source, host tool or MCP server` +
      (suggest.length > 0
        ? `; did you mean: ${suggest.join(', ')}?`
        : '; call tools_catalog for exact names'),
  };
}

export function packsForTools(
  tools: readonly string[],
  index: ToolPackIndex,
): ToolPacksResolution | { error: string } {
  const packs: Record<string, true> = {};
  const unverified: string[] = [];
  for (const tool of tools) {
    // Core services are auto-granted host tools, not pack tools; they need no pack and are not
    // unverified host/MCP references.
    if (CORE_SERVICE_TOOLS.includes(tool)) {
      continue;
    }
    const owners = index.owners.get(tool);
    const owner = owners === undefined ? undefined : owners[0];
    if (owner !== undefined) {
      packs[owner] = true;
      continue;
    }
    if (index.known.has(tool)) {
      unverified.push(tool);
      continue;
    }
    return unknownToolError(tool, index.known);
  }
  return { packs, unverified };
}
