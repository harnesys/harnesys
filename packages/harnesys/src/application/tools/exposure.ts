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
const DEFERRED_HEADER = 'Deferred tools (schemas via load_tools):';

function deferredCatalogLine(name: string, def: ToolDefinition | undefined): string {
  return `- ${name}: ${def?.description ?? ''}`;
}
function deferredCatalogLines(
  deferredPending: readonly string[],
  registry: Map<string, ToolDefinition>,
  described: number,
): string[] {
  const lines = deferredPending
    .slice(0, described)
    .map((n) => deferredCatalogLine(n, registry.get(n)));
  const namesOnly = deferredPending.slice(described);
  if (namesOnly.length > 0) {
    lines.push(`More deferred tools (load_tools by name): ${namesOnly.join(', ')}`);
  }
  return lines;
}
function renderDeferredCatalog(
  deferredPending: readonly string[],
  registry: Map<string, ToolDefinition>,
  described: number,
  overflow: number,
): string {
  const lines = deferredCatalogLines(deferredPending, registry, described);
  if (overflow > 0) {
    lines.push(
      `+${overflow} more deferred tools not listed; load_tools with no names lists every deferred tool`,
    );
  }
  return `${DEFERRED_HEADER}\n${lines.join('\n')}`;
}
export function formatDeferredCatalog(
  deferredPending: string[],
  registry: Map<string, ToolDefinition>,
): string {
  const listed = deferredPending.slice(0, MAX_CATALOG_ENTRIES);
  const overflow = deferredPending.length - listed.length;
  let described = listed.length;
  let text = renderDeferredCatalog(listed, registry, described, overflow);
  while (described > 0 && text.length > MAX_CATALOG_CHARS) {
    described -= 1;
    text = renderDeferredCatalog(listed, registry, described, overflow);
  }
  return text;
}
