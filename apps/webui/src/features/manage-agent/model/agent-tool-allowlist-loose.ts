import type { PackCatalogEntry } from '@harnesys/contracts';
import type { AgentCapabilitiesView } from '@harnesys/studio-shared';
import type { ExplainEntry, ExplainStatus, PermissionGate } from 'harnesys';
import { toolDefaultGateOf } from './agent-tool-actions';
import type {
  ToolAllowlistGroupKind,
  ToolAllowlistPack,
  ToolAllowlistRow,
} from './agent-tool-allowlist';

const GRANTED_EXPLAIN_STATUSES: readonly ExplainStatus[] = ['granted', 'deferred', 'overrode-host'];
const ALLOWLIST_REASON = 'not in agent tools allowlist';

export type ToolAllowlistViewState = 'new' | 'pending' | 'ready' | 'unavailable';

export function toolAllowlistViewState(input: {
  agentId: string | null;
  pending: boolean;
  error: boolean;
  hasView: boolean;
}): ToolAllowlistViewState {
  if (!input.agentId) {
    return 'new';
  }
  if (input.pending) {
    return 'pending';
  }
  if (input.error || !input.hasView) {
    return 'unavailable';
  }
  return 'ready';
}

export function hasGrantedEntry(entries: Map<string, ExplainEntry> | undefined): boolean {
  if (entries === undefined) {
    return false;
  }
  for (const entry of entries.values()) {
    if (entry.status !== 'denied-by-universe' && entry.status !== 'misconfigured') {
      return true;
    }
  }
  return false;
}

export function looseToolGroups(input: {
  view: AgentCapabilitiesView | undefined;
  explicit: boolean;
  requested: ReadonlySet<string>;
}): ToolAllowlistPack[] {
  const registryBySource = new Map<string, Map<string, PermissionGate>>();
  for (const entry of input.view?.registry ?? []) {
    if (entry.source.startsWith('pack:')) {
      continue;
    }
    const names = registryBySource.get(entry.source) ?? new Map<string, PermissionGate>();
    names.set(entry.name, toolDefaultGateOf(entry));
    registryBySource.set(entry.source, names);
  }
  const explainBySource = new Map<string, Map<string, ExplainEntry>>();
  for (const entry of input.view?.explain ?? []) {
    if (entry.kind !== 'tool' || entry.source.startsWith('pack:')) {
      continue;
    }
    const byName = explainBySource.get(entry.source) ?? new Map<string, ExplainEntry>();
    if (!byName.has(entry.item)) {
      byName.set(entry.item, entry);
    }
    explainBySource.set(entry.source, byName);
  }
  const sources = new Set([...registryBySource.keys(), ...explainBySource.keys()]);
  return [...sources].sort(compareLooseSources).map((source) => {
    const registry = registryBySource.get(source) ?? new Map<string, PermissionGate>();
    const explained = explainBySource.get(source) ?? new Map<string, ExplainEntry>();
    const names = new Set([...registry.keys(), ...explained.keys()]);
    const rows = [...names].sort().map((name) =>
      looseToolRow({
        source,
        name,
        entry: explained.get(name),
        granted: registry.has(name),
        defaultGate: registry.get(name) ?? 'allow',
        explicit: input.explicit,
        requested: input.requested.has(name),
      }),
    );
    return {
      name: source,
      kind: looseSourceKind(source),
      granted: rows.some((row) => !row.locked),
      ownerDisabled: false,
      runtimeUnavailable: false,
      misconfigured: false,
      configReason: null,
      tools: rows,
      allowed: rows.filter((row) => row.checked).length,
      total: rows.length,
    };
  });
}

export function missingRequestedToolNames(input: {
  requested: readonly string[];
  groups: readonly ToolAllowlistPack[];
  catalog: readonly PackCatalogEntry[];
  view?: AgentCapabilitiesView;
}): string[] {
  const requested = new Set(input.requested);
  const grantedByView = new Set(input.view?.tools?.granted ?? []);
  for (const entry of input.view?.registry ?? []) {
    grantedByView.add(entry.name);
  }
  const protectedNames = misconfiguredToolNames(input);
  if (input.view?.tools !== undefined) {
    const missing = input.view.tools.missing.filter(
      (name) => requested.has(name) && !grantedByView.has(name) && !protectedNames.has(name),
    );
    return [...new Set(missing)];
  }
  const known = new Set(input.catalog.flatMap((pack) => pack.tools.map((tool) => tool.name)));
  for (const name of grantedByView) {
    known.add(name);
  }
  const unknown = missingRequestedTools(input.requested, known).filter(
    (name) => !protectedNames.has(name),
  );
  const unavailable = unavailableRequestedTools(input.groups).filter(
    (name) => !grantedByView.has(name) && !protectedNames.has(name),
  );
  return [...new Set([...unknown, ...unavailable])];
}

function misconfiguredToolNames(input: {
  catalog: readonly PackCatalogEntry[];
  view?: AgentCapabilitiesView;
}): Set<string> {
  const names = new Set<string>();
  let globalIssue = false;
  for (const issue of input.view?.issues ?? []) {
    if (issue.pack === null) {
      globalIssue = true;
      continue;
    }
    const pack = input.catalog.find((entry) => entry.name === issue.pack);
    for (const tool of pack?.tools ?? []) {
      names.add(tool.name);
    }
  }
  if (globalIssue) {
    for (const pack of input.catalog) {
      for (const tool of pack.tools) {
        names.add(tool.name);
      }
    }
  }
  for (const entry of input.view?.explain ?? []) {
    if (entry.kind === 'tool' && entry.status === 'misconfigured') {
      names.add(entry.item);
    }
  }
  return names;
}

export function missingRequestedTools(
  requested: readonly string[],
  known: Iterable<string>,
): string[] {
  const knownSet = new Set(known);
  return requested.filter((name) => !knownSet.has(name));
}

export function unavailableRequestedTools(groups: readonly ToolAllowlistPack[]): string[] {
  return groups.flatMap((group) =>
    group.tools.filter((tool) => tool.requested && !tool.checked).map((tool) => tool.name),
  );
}

function looseToolRow(input: {
  source: string;
  name: string;
  entry: ExplainEntry | undefined;
  granted: boolean;
  defaultGate: PermissionGate;
  explicit: boolean;
  requested: boolean;
}): ToolAllowlistRow {
  const allowlistExcluded =
    input.entry?.status === 'disabled' && input.entry.reason === ALLOWLIST_REASON;
  const granted =
    allowlistExcluded ||
    input.granted ||
    (input.entry !== undefined && GRANTED_EXPLAIN_STATUSES.includes(input.entry.status));
  const available = granted && input.entry?.status !== 'denied-by-permission';
  let reason: string | null = null;
  if (!available) {
    reason = input.entry?.reason ?? 'Unavailable at runtime.';
  } else if (input.explicit && !input.requested) {
    reason = 'Not selected for this agent.';
  }
  return {
    name: input.name,
    description: allowlistExcluded ? '' : (input.entry?.reason ?? ''),
    checked: available && (input.explicit ? input.requested : true),
    requested: input.requested,
    locked: !available,
    exempt: false,
    deferred: input.entry?.status === 'deferred',
    reason,
    source: input.source,
    overrideDisabled: false,
    exposure: 'direct',
    defaultGate: input.defaultGate,
    actions: [],
    dynamicActions: false,
  };
}

function looseSourceKind(source: string): ToolAllowlistGroupKind {
  if (source.startsWith('mcp:')) {
    return 'mcp';
  }
  if (source.startsWith('plugin:')) {
    return 'plugin';
  }
  return 'host';
}

function compareLooseSources(a: string, b: string): number {
  return sourceRank(a) - sourceRank(b) || a.localeCompare(b);
}

function sourceRank(source: string): number {
  const kind = looseSourceKind(source);
  if (kind === 'host') {
    return 0;
  }
  if (kind === 'mcp') {
    return 1;
  }
  return 2;
}
