import type { PackCatalogTool } from '@harnesys/contracts';
import type {
  AgentCapabilitiesView,
  AgentCapabilityIssue,
  AgentCapabilityRegistryEntry,
  PackAssignment,
  PackOverride,
} from '@harnesys/studio-shared';
import type { ExplainEntry, ExplainKind, ExplainStatus, ToolExposure } from 'harnesys';
import { z } from 'zod';
export const CORE_SOURCE = 'core';
export const LEGACY_DEFAULT_PACK_NAMES = ['core', 'files', 'shell'] as const;
export type PackAssignmentMap = Record<string, PackAssignment | null>;
export function legacyDefaultPackGrants(): PackAssignmentMap {
  const map: PackAssignmentMap = {};
  for (const name of LEGACY_DEFAULT_PACK_NAMES) {
    map[name] = {};
  }
  return map;
}
export function packGrantsForDraft(input: {
  capabilities: PackAssignmentMap | undefined;
  defaulted: boolean;
}): PackAssignmentMap {
  return input.defaulted ? legacyDefaultPackGrants() : (input.capabilities ?? {});
}
const disabledToolsSchema = z.array(z.string().trim().min(1)).max(64);
const toolExposureSchema = z.enum(['direct', 'deferred']);
export const PackOverrideSchema = z.object({
  spec: z.record(z.string(), z.unknown()).optional(),
  disabledTools: disabledToolsSchema.optional(),
  exposure: z.record(z.string(), toolExposureSchema).optional(),
});
export type PackOverrideDraft = z.infer<typeof PackOverrideSchema>;
export const ModeDisabledToolsSchema = disabledToolsSchema;
export const ModeToolExposureSchema = z.record(z.string(), toolExposureSchema);
export const PackAssignmentSchema = z.union([
  z.literal(true),
  z.literal(false),
  PackOverrideSchema,
  z.null(),
]);
export type PackAssignmentDraft = z.infer<typeof PackAssignmentSchema>;
export function isSourceGranted(value: PackAssignment | null | undefined): boolean {
  return value !== undefined && value !== null && value !== false;
}
export function overrideOfAssignment(value: PackAssignment | null | undefined): PackOverride {
  if (typeof value === 'object' && value !== null) {
    return value;
  }
  return {};
}
function asStoredMap(map: PackAssignmentMap): PackAssignmentMap {
  return { ...map };
}
export function setSourceGrant(
  map: PackAssignmentMap,
  name: string,
  granted: boolean,
  saved?: PackAssignmentMap,
): PackAssignmentMap {
  const next = asStoredMap(map);
  if (granted) {
    const current = map[name];
    if (typeof current === 'object' && current !== null) {
      next[name] = current;
      return next;
    }
    next[name] = overrideOfAssignment(saved?.[name]);
    return next;
  }
  next[name] = null;
  return next;
}
export function expandEmptyPreload(map: PackAssignmentMap, packNames: string[]): PackAssignmentMap {
  if (Object.keys(map).length > 0) {
    return map;
  }
  const next: PackAssignmentMap = {};
  for (const name of packNames) {
    next[name] = {};
  }
  return next;
}
export function withDisabledTool(base: PackOverride, tool: string, disable: boolean): PackOverride {
  const current = base.disabledTools ?? [];
  let nextList: string[];
  if (!disable) {
    nextList = current.filter((item) => item !== tool);
  } else if (current.includes(tool)) {
    nextList = current;
  } else {
    nextList = [...current, tool];
  }
  const next: PackOverride = { ...base };
  if (nextList.length > 0) {
    next.disabledTools = nextList;
  } else {
    delete next.disabledTools;
  }
  return next;
}
export function withToolExposure(
  base: PackOverride,
  tool: string,
  exposure: ToolExposure,
): PackOverride {
  return { ...base, exposure: { ...base.exposure, [tool]: exposure } };
}
export function toggleDisabledTool(
  map: PackAssignmentMap,
  name: string,
  tool: string,
  disable: boolean,
): PackAssignmentMap {
  return { ...map, [name]: withDisabledTool(overrideOfAssignment(map[name]), tool, disable) };
}
export function setToolExposure(
  map: PackAssignmentMap,
  name: string,
  tool: string,
  exposure: ToolExposure,
): PackAssignmentMap {
  return { ...map, [name]: withToolExposure(overrideOfAssignment(map[name]), tool, exposure) };
}
export interface SourceCardTool {
  name: string;
  exposure: ToolExposure;
  disabled: boolean;
  overridden: boolean;
  provenance: string;
  status: ExplainStatus;
  reason: string;
}
export function configIssues(view: AgentCapabilitiesView | undefined): AgentCapabilityIssue[] {
  return view?.issues ?? [];
}
export function globalPackConfigIssue(view: AgentCapabilitiesView | undefined): string | undefined {
  return view?.issues?.find((entry) => entry.pack === null)?.reason;
}
export function packConfigIssue(
  view: AgentCapabilitiesView | undefined,
  pack: string,
): string | undefined {
  const issue = view?.issues?.find((entry) => entry.pack === pack);
  if (issue !== undefined) {
    return issue.reason;
  }
  return view?.explain.find(
    (entry) =>
      entry.kind === 'pack' && entry.source === `pack:${pack}` && entry.status === 'misconfigured',
  )?.reason;
}
function registryOf(
  view: AgentCapabilitiesView | undefined,
  name: string,
): AgentCapabilityRegistryEntry | undefined {
  return view?.registry.find((entry) => entry.name === name);
}
const ALLOWLIST_REASON = 'not in agent tools allowlist';
const TERMINAL_STATUSES: ExplainStatus[] = [
  'disabled',
  'misconfigured',
  'dropped-by-mode',
  'denied-by-universe',
];
function isTerminal(entry: ExplainEntry): boolean {
  return TERMINAL_STATUSES.includes(entry.status);
}
export interface SourceToolRowsOptions {
  /**
   * True for the pane that owns this source's disabledTools override (the pack pane).
   * There the draft drives the switch: a saved `disabled` entry with this source's
   * override reason renders togglable instead of frozen. Modes pane omits it.
   */
  ownsDisabledTools?: boolean;
  /**
   * True when the draft grants this pack even though the saved explain still marks
   * it ungranted: the owning pane then drives `pack not granted` rows from the draft.
   */
  draftGranted?: boolean;
}
function lockedOutsideDraft(
  entry: ExplainEntry,
  ownsDisabledTools: boolean,
  draftGranted: boolean,
): boolean {
  if (entry.status === 'misconfigured') {
    return true;
  }
  if (entry.status === 'dropped-by-mode') {
    return true;
  }
  if (entry.status === 'denied-by-universe') {
    return !(ownsDisabledTools && draftGranted && entry.reason === 'pack not granted');
  }
  if (entry.status === 'disabled' && entry.reason === ALLOWLIST_REASON) {
    return true;
  }
  if (!ownsDisabledTools) {
    return isTerminal(entry);
  }
  // The owning pane edits the saved disabledTools override itself, so a plain
  // `disabled` entry (this endpoint only emits it for that override) is draft-driven.
  return false;
}
export function sourceToolRows(
  view: AgentCapabilitiesView | undefined,
  source: string,
  override: PackOverride,
  options: SourceToolRowsOptions = {},
): SourceCardTool[] {
  const entries = (view?.explain ?? [])
    .filter((entry) => entry.kind === 'tool' && entry.source === source)
    .sort((a, b) => a.item.localeCompare(b.item));
  const chosen = new Map<string, ExplainEntry>();
  for (const entry of entries) {
    const prev = chosen.get(entry.item);
    if (prev === undefined || !isTerminal(prev)) {
      chosen.set(entry.item, entry);
    }
  }
  const rows: SourceCardTool[] = [];
  for (const entry of chosen.values()) {
    const draftDisabled = override.disabledTools?.includes(entry.item) ?? false;
    const draftExposure = override.exposure?.[entry.item];
    rows.push({
      name: entry.item,
      exposure: draftExposure ?? registryOf(view, entry.item)?.exposure ?? 'direct',
      disabled:
        draftDisabled ||
        lockedOutsideDraft(
          entry,
          options.ownsDisabledTools === true,
          options.draftGranted === true,
        ),
      overridden: draftDisabled || draftExposure !== undefined,
      provenance: entry.source,
      status: entry.status,
      reason: entry.reason,
    });
  }
  return rows;
}
export interface SourceCardSection {
  kind: ExplainKind;
  label: string;
  items: string[];
}
/**
 * Rows for a source the explain endpoint has no entries for yet (a new agent
 * with no saved capabilities): the pack catalog is the tool list, the draft
 * drives the switches.
 */
export function catalogToolRows(
  tools: PackCatalogTool[],
  override: PackOverride,
): SourceCardTool[] {
  return tools.map((tool) => ({
    name: tool.name,
    exposure: override.exposure?.[tool.name] ?? 'direct',
    disabled: override.disabledTools?.includes(tool.name) ?? false,
    overridden:
      (override.disabledTools?.includes(tool.name) ?? false) ||
      override.exposure?.[tool.name] !== undefined,
    provenance: 'pack catalog',
    status: 'denied-by-universe' as ExplainStatus,
    reason: 'not saved yet',
  }));
}
const PLUGIN_SECTION_LABEL: Record<string, string> = {
  skill: 'Skills',
  mcp: 'MCP',
  hook: 'Hooks',
};
export function sourceSections(
  view: AgentCapabilitiesView | undefined,
  source: string,
): SourceCardSection[] {
  const sections: SourceCardSection[] = [];
  for (const kind of ['skill', 'mcp', 'hook'] as const) {
    const items = [
      ...new Set(
        (view?.explain ?? [])
          .filter((entry) => entry.kind === kind && entry.source === source)
          .map((entry) => entry.item),
      ),
    ].sort((a, b) => a.localeCompare(b));
    if (items.length > 0) {
      sections.push({ kind, label: PLUGIN_SECTION_LABEL[kind] ?? kind, items });
    }
  }
  return sections;
}
