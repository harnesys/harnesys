import { LOAD_TOOLS_NAME } from '../../constants.ts';
import type { ToolDefinition } from '../../ports/tools.ts';

export { LOAD_TOOLS_NAME };
export function loadedToolsOf(state: Record<string, unknown>): string[] {
  const v = state.loadedTools;
  return Array.isArray(v) ? v.filter((n): n is string => typeof n === 'string') : [];
}
export function resolveProgressiveTools(
  resolved: string[],
  registry: Map<string, ToolDefinition>,
  loaded: string[],
): {
  toolNames: string[];
  deferredPending: string[];
} {
  const canLoad = registry.has(LOAD_TOOLS_NAME);
  const deferredPending = canLoad
    ? resolved.filter((n) => registry.get(n)?.exposure === 'deferred' && !loaded.includes(n))
    : [];
  const toolNames =
    deferredPending.length === 0
      ? [...resolved]
      : resolved.filter((n) => !deferredPending.includes(n));
  if (deferredPending.length > 0 && !toolNames.includes(LOAD_TOOLS_NAME)) {
    toolNames.push(LOAD_TOOLS_NAME);
  }
  for (const n of loaded) {
    if (registry.has(n) && !toolNames.includes(n)) {
      toolNames.push(n);
    }
  }
  return { toolNames, deferredPending };
}

interface SourceCount {
  source: string;
  count: number;
}

function compareSourceCounts(a: SourceCount, b: SourceCount): number {
  if (a.count !== b.count) {
    return b.count - a.count;
  }
  if (a.source === b.source) {
    return 0;
  }
  return a.source < b.source ? -1 : 1;
}

export function formatDeferredSummary(
  deferredPending: readonly string[],
  registry: Map<string, ToolDefinition>,
): string {
  if (deferredPending.length === 0) {
    return '';
  }
  const counts = new Map<string, number>();
  for (const name of deferredPending) {
    const source = registry.get(name)?.source ?? 'host';
    counts.set(source, (counts.get(source) ?? 0) + 1);
  }
  const breakdown = [...counts.entries()]
    .map(([source, count]): SourceCount => ({ source, count }))
    .sort(compareSourceCounts)
    .map((entry) => `${entry.source} ${entry.count}`)
    .join(', ');
  return [
    `Deferred tools: ${deferredPending.length} not loaded in this run, every one loadable via load_tools.`,
    `By source: ${breakdown}`,
    'List: load_tools() (compact rows, paginated). Narrow: query, exposure, state, source, group.',
    'Load: load_tools({ names: ["exact"] }) or names: ["group:<alias>"].',
  ].join('\n');
}
