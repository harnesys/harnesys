import type { PackCatalogEntry, PackCatalogTool } from '@harnesys/contracts';
import type { AgentCapabilitiesView } from '@harnesys/studio-shared';
import type { ExplainEntry } from 'harnesys';
import { hasGrantedEntry, looseToolGroups } from './agent-tool-allowlist-loose';
import type { AgentToolsDraft } from './agent-tools-payload';
import {
  CORE_SOURCE,
  globalPackConfigIssue,
  isSourceGranted,
  overrideOfAssignment,
  type PackAssignmentMap,
  packConfigIssue,
} from './draft-overrides';

export {
  missingRequestedToolNames,
  missingRequestedTools,
  toolAllowlistViewState,
  unavailableRequestedTools,
} from './agent-tool-allowlist-loose';

export interface ToolAllowlistRow {
  name: string;
  description: string;
  checked: boolean;
  requested: boolean;
  locked: boolean;
  exempt: boolean;
  deferred: boolean;
  reason: string | null;
}

export type ToolAllowlistGroupKind = 'pack' | 'host' | 'mcp' | 'plugin';

export interface ToolAllowlistPack {
  name: string;
  kind: ToolAllowlistGroupKind;
  granted: boolean;
  ownerDisabled: boolean;
  runtimeUnavailable: boolean;
  misconfigured: boolean;
  configReason: string | null;
  tools: ToolAllowlistRow[];
  allowed: number;
  total: number;
}

const ALLOWLIST_REASON = 'not in agent tools allowlist';

export function isToolAllowlistMode(tools: AgentToolsDraft): tools is string[] {
  return Array.isArray(tools);
}

export function seedToolAllowlist(input: {
  catalog: readonly PackCatalogEntry[];
  capabilities: PackAssignmentMap;
  effective?: readonly string[];
}): string[] {
  const tools: string[] = [];
  const seen = new Set<string>();
  const add = (name: string) => {
    if (seen.has(name)) {
      return;
    }
    seen.add(name);
    tools.push(name);
  };
  const coreTools = new Set(
    input.catalog
      .filter((pack) => pack.name === CORE_SOURCE)
      .flatMap((pack) => pack.tools.map((tool) => tool.name)),
  );
  for (const name of input.effective ?? []) {
    if (!coreTools.has(name)) {
      add(name);
    }
  }
  if (input.effective !== undefined) {
    return tools;
  }
  for (const pack of input.catalog) {
    if (pack.name === CORE_SOURCE) {
      continue;
    }
    const state = packState(pack.name, input.capabilities);
    if (!state.granted) {
      continue;
    }
    const disabled = new Set(
      overrideOfAssignment(input.capabilities[pack.name]).disabledTools ?? [],
    );
    for (const tool of pack.tools) {
      if (!disabled.has(tool.name)) {
        add(tool.name);
      }
    }
  }
  return tools;
}

export function materializeInferredGrants(input: {
  catalog: readonly PackCatalogEntry[];
  capabilities: PackAssignmentMap;
  view?: AgentCapabilitiesView;
}): PackAssignmentMap {
  const index = explainIndex(input.view);
  let next: PackAssignmentMap | null = null;
  for (const pack of input.catalog) {
    if (Object.hasOwn(input.capabilities, pack.name)) {
      continue;
    }
    const source = `pack:${pack.name}`;
    const inferred =
      index.registrySources.has(source) || hasGrantedEntry(index.toolEntriesByPack.get(source));
    if (!inferred) {
      continue;
    }
    next = { ...(next ?? input.capabilities), [pack.name]: {} };
  }
  return next ?? input.capabilities;
}

export function toggleToolInAllowlist(
  current: readonly string[],
  name: string,
  enable: boolean,
): string[] {
  if (enable) {
    return current.includes(name) ? [...current] : [...current, name];
  }
  return current.filter((item) => item !== name);
}

export function canToggleTool(row: ToolAllowlistRow): boolean {
  return !row.locked;
}

export function buildToolAllowlist(input: {
  catalog: readonly PackCatalogEntry[];
  capabilities: PackAssignmentMap;
  tools: AgentToolsDraft;
  view?: AgentCapabilitiesView;
}): ToolAllowlistPack[] {
  const explicit = isToolAllowlistMode(input.tools);
  const requested = new Set(input.tools ?? []);
  const index = explainIndex(input.view);
  const globalIssue = globalPackConfigIssue(input.view);
  const packGroups = input.catalog.map((pack) => {
    const source = `pack:${pack.name}`;
    const entries = index.toolEntriesByPack.get(source);
    const state = packState(
      pack.name,
      input.capabilities,
      index.registrySources.has(source) || hasGrantedEntry(entries),
    );
    const packEntry = index.packEntryByPack.get(source);
    const issue = packConfigIssue(input.view, pack.name);
    let configReason: string | null = null;
    if (packEntry?.status === 'misconfigured') {
      configReason = packEntry.reason;
    } else if (issue !== undefined) {
      configReason = `invalid pack configuration: ${issue}`;
    } else if (globalIssue !== undefined) {
      configReason = `invalid pack configuration: ${globalIssue}`;
    }
    const misconfigured = configReason !== null;
    const runtimeUnavailable =
      !misconfigured &&
      (packEntry?.reason.includes('unavailable at runtime') === true ||
        packEntry?.reason.includes('runtime-unavailable') === true);
    const override = overrideOfAssignment(input.capabilities[pack.name]);
    const disabledTools = new Set(override.disabledTools ?? []);
    const rows = pack.tools.map((tool) =>
      toolRow({
        packName: pack.name,
        tool,
        entry: entries?.get(tool.name),
        explicit,
        requested: requested.has(tool.name),
        pack: state,
        runtimeUnavailable,
        misconfigured,
        configReason,
        ownerDisabledTool: disabledTools.has(tool.name),
        deferred:
          entries?.get(tool.name)?.status === 'deferred' ||
          override.exposure?.[tool.name] === 'deferred',
      }),
    );
    return {
      name: pack.name,
      kind: 'pack' as const,
      granted: state.granted && !misconfigured,
      ownerDisabled: misconfigured ? false : state.ownerDisabled,
      runtimeUnavailable,
      misconfigured,
      configReason,
      tools: rows,
      allowed: rows.filter((row) => row.checked).length,
      total: rows.length,
    };
  });
  return [...packGroups, ...looseToolGroups({ view: input.view, explicit, requested })];
}

interface ExplainIndex {
  registrySources: Set<string>;
  packEntryByPack: Map<string, ExplainEntry>;
  toolEntriesByPack: Map<string, Map<string, ExplainEntry>>;
}

function explainIndex(view: AgentCapabilitiesView | undefined): ExplainIndex {
  const registrySources = new Set((view?.registry ?? []).map((entry) => entry.source));
  const packEntryByPack = new Map<string, ExplainEntry>();
  const toolEntriesByPack = new Map<string, Map<string, ExplainEntry>>();
  for (const entry of view?.explain ?? []) {
    if (!entry.source.startsWith('pack:')) {
      continue;
    }
    if (entry.kind === 'pack') {
      packEntryByPack.set(entry.source, entry);
      continue;
    }
    if (entry.kind !== 'tool') {
      continue;
    }
    const byName = toolEntriesByPack.get(entry.source) ?? new Map<string, ExplainEntry>();
    if (!byName.has(entry.item)) {
      byName.set(entry.item, entry);
    }
    toolEntriesByPack.set(entry.source, byName);
  }
  return { registrySources, packEntryByPack, toolEntriesByPack };
}

function packState(
  name: string,
  capabilities: PackAssignmentMap,
  inferredGranted = false,
): { granted: boolean; ownerDisabled: boolean } {
  if (!Object.hasOwn(capabilities, name)) {
    return { granted: inferredGranted, ownerDisabled: false };
  }
  const granted = isSourceGranted(capabilities[name]);
  return { granted, ownerDisabled: !granted };
}

function toolRow(input: {
  packName: string;
  tool: PackCatalogTool;
  entry: ExplainEntry | undefined;
  explicit: boolean;
  requested: boolean;
  pack: { granted: boolean; ownerDisabled: boolean };
  runtimeUnavailable: boolean;
  misconfigured: boolean;
  configReason: string | null;
  ownerDisabledTool: boolean;
  deferred: boolean;
}): ToolAllowlistRow {
  const core = input.packName === CORE_SOURCE && input.pack.granted && !input.misconfigured;
  const reason = unavailableReason(input);
  if (core) {
    return {
      name: input.tool.name,
      description: input.tool.description,
      checked: true,
      requested: input.requested,
      locked: true,
      exempt: true,
      deferred: input.deferred,
      reason: 'Core tools stay available while the core pack is on.',
    };
  }
  if (reason !== null) {
    return {
      name: input.tool.name,
      description: input.tool.description,
      checked: false,
      requested: input.requested,
      locked: true,
      exempt: false,
      deferred: input.deferred,
      reason,
    };
  }
  const checked = input.explicit ? input.requested : true;
  return {
    name: input.tool.name,
    description: input.tool.description,
    checked,
    requested: input.requested,
    locked: false,
    exempt: false,
    deferred: input.deferred,
    reason: null,
  };
}

function unavailableReason(input: {
  pack: { granted: boolean; ownerDisabled: boolean };
  runtimeUnavailable: boolean;
  misconfigured: boolean;
  configReason: string | null;
  ownerDisabledTool: boolean;
  entry: ExplainEntry | undefined;
}): string | null {
  if (input.misconfigured) {
    return input.configReason ?? 'Invalid pack configuration. Ask the owner to fix it.';
  }
  if (input.runtimeUnavailable) {
    return 'Unavailable at runtime: this host or fleet does not provide the pack.';
  }
  if (!input.pack.granted) {
    return input.pack.ownerDisabled
      ? 'Pack disabled by the owner. Ask the owner to enable it.'
      : 'Pack not granted. Grant it before selecting its tools.';
  }
  if (input.ownerDisabledTool) {
    return 'Tool disabled by the owner. Ask the owner to enable it.';
  }
  const entry = input.entry;
  if (entry === undefined || isStaleAgainstDraft(entry, input.pack.granted)) {
    return null;
  }
  if (entry.status === 'disabled') {
    return entry.reason === ALLOWLIST_REASON ? null : entry.reason;
  }
  if (
    entry.status === 'dropped-by-mode' ||
    entry.status === 'denied-by-universe' ||
    entry.status === 'denied-by-permission'
  ) {
    return entry.reason;
  }
  return null;
}

function isStaleAgainstDraft(entry: ExplainEntry, draftGranted: boolean): boolean {
  if (!draftGranted) {
    return false;
  }
  if (entry.status === 'denied-by-universe' && entry.reason.includes('not granted')) {
    return true;
  }
  if (entry.status === 'disabled' && entry.reason.includes('owner-disabled')) {
    return true;
  }
  return entry.status === 'disabled' && entry.reason === 'disabled in pack override';
}
