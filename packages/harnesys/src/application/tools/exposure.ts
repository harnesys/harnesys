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
function deferredCatalogLine(name: string, def: ToolDefinition | undefined): string {
  return `- ${name}: ${def?.description ?? ''}`;
}
function clipCatalogLine(line: string, maxChars: number): string {
  if (line.length <= maxChars) {
    return line;
  }
  const clipped = line.slice(0, Math.max(0, maxChars - 1));
  const last = clipped.charCodeAt(clipped.length - 1);
  const safe = last >= 0xd800 && last <= 0xdbff ? clipped.slice(0, -1) : clipped;
  return `${safe}…`;
}
function deferredCatalogLines(
  deferredPending: string[],
  registry: Map<string, ToolDefinition>,
  kept: number,
): string[] {
  const lines = deferredPending.slice(0, kept).map((n) => deferredCatalogLine(n, registry.get(n)));
  if (deferredPending.length > kept) {
    lines.push(`+${deferredPending.length - kept} more`);
  }
  return lines;
}
function renderDeferredCatalog(
  deferredPending: string[],
  registry: Map<string, ToolDefinition>,
  kept: number,
): string {
  return assembleDeferredCatalog(deferredCatalogLines(deferredPending, registry, kept));
}
function assembleDeferredCatalog(lines: string[]): string {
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
  const lone = deferredPending[0];
  if (kept === 1 && lone !== undefined && text.length > MAX_CATALOG_CHARS) {
    const line = deferredCatalogLine(lone, registry.get(lone));
    const lines = deferredCatalogLines(deferredPending, registry, kept);
    lines[0] = clipCatalogLine(line, MAX_CATALOG_CHARS - (text.length - line.length));
    text = assembleDeferredCatalog(lines);
  }
  return text;
}
