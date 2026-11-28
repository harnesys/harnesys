import { LOAD_TOOLS_NAME, MAX_CATALOG_CHARS, MAX_CATALOG_ENTRIES } from '../../constants.ts';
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
function renderDeferredCatalog(
  deferredPending: string[],
  registry: Map<string, ToolDefinition>,
  kept: number,
): string {
  const lines = deferredPending.slice(0, kept).map((n) => {
    const def = registry.get(n);
    return `- ${n}: ${def?.description ?? ''}`;
  });
  if (deferredPending.length > kept) {
    lines.push(`+${deferredPending.length - kept} more`);
  }
  return `Deferred tools (schemas via load_tools):\n${lines.join('\n')}`;
}
export function formatDeferredCatalog(
  deferredPending: string[],
  registry: Map<string, ToolDefinition>,
): string {
  let kept = Math.min(deferredPending.length, MAX_CATALOG_ENTRIES);
  let text = renderDeferredCatalog(deferredPending, registry, kept);
  while (kept > 1 && text.length > MAX_CATALOG_CHARS) {
    kept -= 1;
    text = renderDeferredCatalog(deferredPending, registry, kept);
  }
  return text;
}
