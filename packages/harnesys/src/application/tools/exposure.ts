import { LOAD_TOOLS_NAME, MAX_CATALOG_CHARS, MAX_CATALOG_ENTRIES } from '../../constants.ts';
import type { ToolDefinition, ToolState } from '../../ports/tools.ts';
import type { ExplainEntry } from '../capability-explain.ts';
import { isOverrideDisabledReason } from '../capability-explain.ts';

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
const MORE_PREFIX = 'More deferred tools (load_tools by name): ';

interface DeferredCatalogEntry {
  name: string;
  state: ToolState;
  source?: string;
  description?: string;
  reason?: string;
}

function catalogEntryOf(
  name: string,
  def: ToolDefinition | undefined,
  state: ToolState,
  source: string | undefined,
  reason?: string,
): DeferredCatalogEntry {
  return {
    name,
    state,
    ...(source !== undefined ? { source } : {}),
    ...(def?.description !== undefined ? { description: def.description } : {}),
    ...(reason !== undefined ? { reason } : {}),
  };
}

function explainStateOf(entry: ExplainEntry): ToolState | undefined {
  switch (entry.status) {
    case 'deferred':
      return 'granted-deferred';
    case 'disabled':
      return isOverrideDisabledReason(entry.reason) ? 'denied(override)' : undefined;
    case 'denied-by-universe':
      return entry.source.startsWith('mcp:') ? 'mcp-unavailable' : undefined;
    default:
      return undefined;
  }
}

function deferredCatalogEntries(
  deferredPending: readonly string[],
  registry: Map<string, ToolDefinition>,
  explain?: readonly ExplainEntry[],
): DeferredCatalogEntry[] {
  const entries = new Map<string, DeferredCatalogEntry>();
  for (const name of deferredPending) {
    const def = registry.get(name);
    entries.set(name, catalogEntryOf(name, def, 'granted-deferred', def?.source));
  }
  for (const entry of explain ?? []) {
    if (entry.kind !== 'tool' || entries.has(entry.item)) {
      continue;
    }
    if (entry.status === 'deferred' && registry.has(entry.item)) {
      continue;
    }
    const state = explainStateOf(entry);
    if (state === undefined) {
      continue;
    }
    entries.set(
      entry.item,
      catalogEntryOf(
        entry.item,
        registry.get(entry.item),
        state,
        entry.source,
        state === 'granted-deferred' ? undefined : entry.reason,
      ),
    );
  }
  return [...entries.values()];
}

function entryLabel(entry: DeferredCatalogEntry): string {
  const source = entry.source === undefined ? '' : `, ${entry.source}`;
  return `${entry.name} (${entry.state}${source})`;
}

function describedLine(entry: DeferredCatalogEntry): string {
  const detail = entry.description ?? entry.reason;
  return detail === undefined || detail.length === 0
    ? `- ${entryLabel(entry)}`
    : `- ${entryLabel(entry)}: ${detail}`;
}

function moreLines(entries: readonly DeferredCatalogEntry[]): string[] {
  if (entries.length === 0) {
    return [];
  }
  const lines: string[] = [];
  let current = MORE_PREFIX;
  for (const entry of entries) {
    const token = entryLabel(entry);
    const next = current === MORE_PREFIX ? current + token : `${current}, ${token}`;
    if (current.length > MORE_PREFIX.length && next.length > MAX_CATALOG_CHARS) {
      lines.push(current);
      current = MORE_PREFIX + token;
      continue;
    }
    current = next;
  }
  lines.push(current);
  return lines;
}

function renderCatalog(entries: readonly DeferredCatalogEntry[], described: number): string {
  const describedLines = entries.slice(0, described).map(describedLine);
  const names = entries.slice(described);
  return [DEFERRED_HEADER, ...describedLines, ...moreLines(names)].join('\n');
}

export function formatDeferredCatalog(
  deferredPending: string[],
  registry: Map<string, ToolDefinition>,
  explain?: readonly ExplainEntry[],
): string {
  const entries = deferredCatalogEntries(deferredPending, registry, explain);
  if (entries.length === 0) {
    return '';
  }
  let described = Math.min(entries.length, MAX_CATALOG_ENTRIES);
  let describedSection = [DEFERRED_HEADER, ...entries.slice(0, described).map(describedLine)].join(
    '\n',
  );
  while (described > 0 && describedSection.length > MAX_CATALOG_CHARS) {
    described -= 1;
    describedSection = [DEFERRED_HEADER, ...entries.slice(0, described).map(describedLine)].join(
      '\n',
    );
  }
  return renderCatalog(entries, described);
}
