import type { PackCatalogEntry, PackCatalogTool } from '@harnesys/contracts';
import type { AgentCapabilitiesView, AgentCapabilityRegistryEntry } from '@harnesys/studio-shared';
import type { ExplainEntry, PermissionGate, ToolExposure } from 'harnesys';
import {
  type ToolActionSpec,
  toolActionsOf,
  toolDefaultGateOf,
  toolHasDynamicAction,
} from './agent-tool-actions';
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
  /** True when the agent can call the tool now. */
  checked: boolean;
  /** Named in the agent's explicit tool list. */
  requested: boolean;
  /** Unavailable for a reason the agent's own tool selection cannot fix. */
  locked: boolean;
  exempt: boolean;
  deferred: boolean;
  /** Why the tool is off; null when it is on. */
  reason: string | null;
  source: string;
  /** Off through the pack's disabledTools setting. */
  overrideDisabled: boolean;
  exposure: ToolExposure;
  /** Default gate from catalog metadata; fallback when no explicit tool policy is set. */
  defaultGate: PermissionGate;
  /** Flat action enum entries for tools with a per-action policy surface. */
  actions: ToolActionSpec[];
  /** True when the tool takes a free-form `action` string declared dynamically by its source. */
  dynamicActions: boolean;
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
    const rows = pack.tools.map((tool) => {
      const entry = entries?.get(tool.name);
      const exposure =
        override.exposure?.[tool.name] ?? index.registryByName.get(tool.name)?.exposure;
      return toolRow({
        packName: pack.name,
        tool,
        entry,
        explicit,
        requested: requested.has(tool.name),
        pack: state,
        runtimeUnavailable,
        misconfigured,
        configReason,
        overrideDisabled: disabledTools.has(tool.name),
        exposure: exposure ?? 'direct',
        deferred: entry?.status === 'deferred' || exposure === 'deferred',
      });
    });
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
  registryByName: Map<string, AgentCapabilityRegistryEntry>;
  packEntryByPack: Map<string, ExplainEntry>;
  toolEntriesByPack: Map<string, Map<string, ExplainEntry>>;
}

export function explainIndex(view: AgentCapabilitiesView | undefined): ExplainIndex {
  const registryByName = new Map((view?.registry ?? []).map((entry) => [entry.name, entry]));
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
  return { registrySources, registryByName, packEntryByPack, toolEntriesByPack };
}

export function packState(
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
  overrideDisabled: boolean;
  exposure: ToolExposure;
  deferred: boolean;
}): ToolAllowlistRow {
  const base = {
    name: input.tool.name,
    description: input.tool.description,
    requested: input.requested,
    exempt: false as const,
    deferred: input.deferred,
    source: input.packName,
    overrideDisabled: input.overrideDisabled,
    exposure: input.exposure,
    defaultGate: toolDefaultGateOf(input.tool),
    actions: toolActionsOf(input.tool),
    dynamicActions: toolHasDynamicAction(input.tool),
  };
  const core = input.packName === CORE_SOURCE && input.pack.granted && !input.misconfigured;
  if (core) {
    return {
      ...base,
      overrideDisabled: false,
      checked: true,
      locked: true,
      exempt: true,
      reason: 'Core tools stay available while the core pack is on.',
    };
  }
  const reason = unavailableReason(input);
  if (reason !== null) {
    return { ...base, checked: false, locked: true, reason };
  }
  if (input.overrideDisabled) {
    return {
      ...base,
      checked: false,
      locked: false,
      reason: 'Off in the pack settings of this agent. Turn it on to enable.',
    };
  }
  return {
    ...base,
    checked: input.explicit ? input.requested : true,
    locked: false,
    reason: input.explicit && !input.requested ? 'Not selected for this agent.' : null,
  };
}

function unavailableReason(input: {
  pack: { granted: boolean; ownerDisabled: boolean };
  runtimeUnavailable: boolean;
  misconfigured: boolean;
  configReason: string | null;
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
