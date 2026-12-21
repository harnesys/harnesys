import type { AgentDefinition, ModeCapabilityFields } from '../domain/agent-definition.ts';
import type {
  PackAssignment,
  PackAvailability,
  PackOverride,
  PackRegistration,
} from '../domain/pack.ts';
import type { PathEntrySpec } from '../domain/plugin-ir.ts';
import type { AgentRosterEntry } from '../ports/create-runtime.ts';
import type { PermissionMap } from '../ports/permissions.ts';
import type { SkillRegistry } from '../ports/skills.ts';
import type { ToolDefinition, ToolExposure } from '../ports/tools.ts';
import type {
  CapabilitySource,
  ExplainEntry,
  ExplainLog,
  RunRegistry,
} from './capability-explain.ts';
import {
  createExplainLog,
  deniedOpReason,
  INTERACTIVE_HIDDEN_REASON,
  isOn,
  overrideOf,
  PACK_PREFIX,
  packNameOf,
} from './capability-explain.ts';
import { collectPackOutputs, collectSubagents, explainMcpGrants } from './capability-outputs.ts';
import type { LlmNoteProvider } from './llm-notes.ts';
import type { PackRunMap, PackRunOutput } from './packs/pack-run.ts';
import { buildPackRun, effectiveSkillRegistry } from './packs/pack-run.ts';
import { createSkillsListTool } from './skills/create-skills-list-tool.ts';
import { resolveToolAlias } from './tool-aliases.ts';
import type {
  CapabilityBoundaries,
  ModeBindingSource,
  SkillAvailability,
  ToolAvailability,
} from './tool-availability.ts';
import {
  COLLISION_REASON_PREFIX,
  CORE_SERVICE_TOOLS,
  DISALLOWED_TOOLS_REASON,
  isModeDiscoveryTool,
  isToolAllowed,
  isToolAllowlistExempt,
  packAvailabilityReason,
  TOOLS_ALLOWLIST_REASON,
  toolAllowlistOf,
  toolAvailabilityOf,
  toolAvailabilityReason,
} from './tool-availability.ts';

export type { ModeCapabilityFields } from '../domain/agent-definition.ts';
export type {
  CapabilitySource,
  ExplainEntry,
  ExplainKind,
  ExplainStatus,
  RunRegistry,
  RunToolEntry,
} from './capability-explain.ts';
export { isOn, PACK_PREFIX, projectToolRegistry } from './capability-explain.ts';
export interface CapabilityToolPolicy {
  denyPacks?: readonly string[];
  denyTools?: readonly string[];
  denyGroups?: readonly string[];
  denyInteractive?: boolean;
  reason?: string;
}

export const WORKFLOW_STEP_TOOL_POLICY: CapabilityToolPolicy = {
  denyPacks: ['workflows', 'orchestration', 'delegation'],
  denyGroups: ['agents'],
  denyTools: [
    'ask_user',
    'map',
    'wait',
    'agents_spawn',
    'agents_handoff',
    'agents_status',
    'agents_send',
    'agents_stop',
    'workflow_list',
    'workflow_get',
    'workflow_create',
    'workflow_update',
    'workflow_validate',
    'workflow_publish',
    'workflow_archive',
    'workflow_run',
    'workflow_status',
    'workflow_events',
    'workflow_control',
    'workflow_step_retry',
    'workflow_templates_list',
    'workflow_template_instantiate',
    'workflow_export',
    'workflow_import',
  ],
  denyInteractive: true,
  reason: 'workflow agent step policy',
};

export interface CapabilityUniverse {
  registrations: PackRegistration[];
  baseRegistry: Map<string, ToolDefinition>;
  roster: AgentRosterEntry[];
  fsSkills?: SkillRegistry;
  makeLoadTools: (registry: RunRegistry) => ToolDefinition;

  discoverTool?: (name: string) => ToolDefinition | undefined;
  makeLoadSkill?: (packOutputs: PackRunOutput[]) => ToolDefinition[];
  /** Skills v2 rollout flag (org-level). */
  skillsV2?: boolean;
  /** Org skills policy (`open` = org-wide access, `restricted` = legacy allowlist). */
  skillsPolicy?: 'open' | 'restricted';
  /** Org-level kill switch for the whole skills feature. */
  skillsEnabled?: boolean;
  mode?: ModeCapabilityFields;
  modeSource?: ModeBindingSource;
  sandbox?: boolean;
  permissions?: PermissionMap;
  toolPolicy?: CapabilityToolPolicy;
}
export interface CapabilitySet {
  registry: RunRegistry;
  packOutputs: PackRunMap;
  skills: string[];
  mcpServers: string[];
  subagents: AgentRosterEntry[];
  notes: LlmNoteProvider[];
  pathEntries: PathEntrySpec[];
  explain: ExplainEntry[];
  fatal: string[];
  boundaries: CapabilityBoundaries;
  /** Skills v2 org-wide access enabled for this target. */
  openSkills: boolean;
  discoverTool?: (name: string) => ToolDefinition | undefined;
}
export type { CapabilityBoundaries };
export { CORE_SERVICE_TOOLS };
export function sandboxUniverse(
  universe: CapabilityUniverse,
  permissions?: PermissionMap,
): CapabilityUniverse {
  return {
    ...universe,
    sandbox: true,
    ...(permissions !== undefined ? { permissions } : {}),
  };
}
const CORE_PACK = 'core';
interface Assembly {
  registry: RunRegistry;
  ex: ExplainLog;
  fatal: string[];
}
interface PackLayer {
  outputs: PackRunMap;
  enabled: PackRunOutput[];
  excluded: Set<string>;
  registered: Set<string>;
}
export function resolveCapabilitySet(
  def: AgentDefinition,
  universe: CapabilityUniverse,
): CapabilitySet {
  const ex = createExplainLog();
  const asm: Assembly = { registry: new Map(), ex, fatal: [] };
  const layer = buildPackLayer(def, universe);
  const packs = buildPackAvailability(def, universe, layer);
  const toolPacks = mapToolPacks(universe.registrations);
  grantHostTools(asm, def, universe);
  reportAssignments(asm, def, layer);
  grantPackTools(asm, layer);
  applySourceOverrides(asm, def, layer);
  subtractDisallowed(asm, def);
  applyAgentExposure(asm, def);
  applyMode(asm, def, universe.mode ?? def.mode);
  applyToolPolicy(asm, universe.toolPolicy);
  applySandbox(asm, universe);
  applyDeniedOps(asm, universe);
  applyToolAllowlist(asm, def);
  grantCoreServices(asm, def, universe, layer.enabled);
  const collected = collectPackOutputs(asm.ex, def, layer.enabled);
  const mcpServers = [...new Set(def.mcpServers ?? [])];
  explainMcpGrants(asm.ex, mcpServers);
  const subagents = collectSubagents(asm.ex, def, universe.roster);
  const boundaries = buildBoundaries(def, universe, layer, asm, packs);
  reportMissingRequestedTools(asm, def, boundaries);
  const discoverTool = filteredDiscover(def, universe, packs, toolPacks);
  return {
    registry: asm.registry,
    packOutputs: layer.outputs,
    skills: collected.skills,
    mcpServers,
    subagents,
    notes: collected.notes,
    pathEntries: [],
    explain: ex.entries,
    fatal: asm.fatal,
    boundaries,
    openSkills: universe.skillsV2 === true && universe.skillsPolicy !== 'restricted',
    ...(discoverTool !== undefined ? { discoverTool } : {}),
  };
}
function buildPackLayer(def: AgentDefinition, universe: CapabilityUniverse): PackLayer {
  const { outputs, enabled, excluded } = buildPackRun(def, universe.registrations);
  return {
    outputs,
    enabled,
    excluded,
    registered: new Set(universe.registrations.map((r) => r.pack.name)),
  };
}
function grantHostTools(asm: Assembly, def: AgentDefinition, universe: CapabilityUniverse): void {
  const allowedServers = new Set(def.mcpServers ?? []);
  for (const [name, tool] of universe.baseRegistry) {
    if (CORE_SERVICE_TOOLS.includes(name)) {
      continue;
    }
    const server = tool.operations?.includes('mcp') === true ? tool.group : undefined;
    if (server !== undefined && !allowedServers.has(server)) {
      continue;
    }
    const source: CapabilitySource = server !== undefined ? `mcp:${server}` : 'host';
    asm.registry.set(name, {
      def: { ...tool, source },
      exposure: tool.exposure ?? 'direct',
      source,
    });
    const reason = server !== undefined ? 'mcp server grant' : 'host baseRegistry';
    asm.ex.granted(name, 'tool', source, reason);
  }
}
function reportAssignments(asm: Assembly, def: AgentDefinition, layer: PackLayer): void {
  const issues = packIssuesOf(def);
  for (const [name, assignment] of Object.entries(declaredPacks(def))) {
    if (!isOn(assignment)) {
      const issue = issues.get(name);
      if (issue !== undefined) {
        asm.ex.misconfigured(
          name,
          'pack',
          `${PACK_PREFIX}${name}`,
          `invalid pack configuration: ${issue}`,
        );
        continue;
      }
      asm.ex.disabled(
        name,
        'pack',
        `${PACK_PREFIX}${name}`,
        packAvailabilityReason(name, 'owner-disabled'),
      );
      continue;
    }
    if (!layer.registered.has(name)) {
      asm.fatal.push(`pack "${name}" is not registered by the host`);
      asm.ex.deniedByUniverse(
        name,
        'pack',
        `${PACK_PREFIX}${name}`,
        packAvailabilityReason(name, 'runtime-unavailable'),
      );
      continue;
    }
    if (layer.outputs.has(name)) {
      continue;
    }
    const reason = layer.excluded.has(name)
      ? 'create threw without ports'
      : 'dropped by registry validation (ports/scope or spec)';
    asm.ex.deniedByUniverse(name, 'pack', `${PACK_PREFIX}${name}`, reason);
    if ((overrideOf(assignment).disabledTools?.length ?? 0) > 0) {
      asm.fatal.push(`pack "${name}" carries disabledTools but the source is not active`);
    }
  }
}
function grantPackTools(asm: Assembly, layer: PackLayer): void {
  for (const out of layer.enabled) {
    const source: CapabilitySource = `${PACK_PREFIX}${out.reg.pack.name}`;
    for (const tool of out.tools) {
      const prev = asm.registry.get(tool.name);
      if (prev?.source.startsWith(PACK_PREFIX)) {
        asm.ex.deniedByUniverse(
          tool.name,
          'tool',
          source,
          `${COLLISION_REASON_PREFIX}${prev.source}`,
        );
        continue;
      }
      asm.registry.set(tool.name, {
        def: { ...tool, source },
        exposure: tool.exposure ?? 'direct',
        source,
      });
      if (prev !== undefined) {
        asm.ex.overrodeHost(tool.name, 'tool', source, source);
      } else {
        asm.ex.granted(tool.name, 'tool', source, 'pack create');
      }
    }
  }
}
function applySourceOverrides(asm: Assembly, def: AgentDefinition, layer: PackLayer): void {
  for (const out of layer.enabled) {
    const ovr = overrideOf(def.packs?.[out.reg.pack.name]);
    subtractSourceDisabled(asm, out, ovr);
    applySourceExposure(asm, out, ovr);
  }
}
function subtractSourceDisabled(asm: Assembly, out: PackRunOutput, ovr: PackOverride): void {
  const source: CapabilitySource = `${PACK_PREFIX}${out.reg.pack.name}`;
  for (const name of ovr.disabledTools ?? []) {
    const entry = asm.registry.get(name);
    if (entry === undefined || entry.source !== source) {
      asm.fatal.push(`${source}: disabledTools "${name}" is not an output of this source`);
      continue;
    }
    asm.registry.delete(name);
    asm.ex.disabled(name, 'tool', source, `${source} disabledTools override`);
  }
}
function applySourceExposure(asm: Assembly, out: PackRunOutput, ovr: PackOverride): void {
  const source: CapabilitySource = `${PACK_PREFIX}${out.reg.pack.name}`;
  for (const [name, exposure] of Object.entries(ovr.exposure ?? {})) {
    const entry = asm.registry.get(name);
    if (entry === undefined || entry.source !== source) {
      asm.fatal.push(`${source}: exposure override "${name}" is not an output of this source`);
      continue;
    }
    entry.exposure = exposure;
    const reason = `${source} exposure override`;
    if (exposure === 'deferred') {
      asm.ex.deferred(name, 'tool', source, reason);
    } else {
      asm.ex.granted(name, 'tool', source, reason);
    }
  }
}
function subtractDisallowed(asm: Assembly, def: AgentDefinition): void {
  const blocked = new Set((def.disallowedTools ?? []).map(resolveToolAlias));
  for (const [name, entry] of asm.registry) {
    if (!blocked.has(name)) {
      continue;
    }
    asm.registry.delete(name);
    asm.ex.disabled(name, 'tool', entry.source, DISALLOWED_TOOLS_REASON);
  }
}
function applyAgentExposure(asm: Assembly, def: AgentDefinition): void {
  applyExposureDefault(asm, def.exposureDefault, 'agent exposureDefault');
  applyExposureMap(asm, def.exposure, 'agent exposure override');
}
function applyExposureDefault(
  asm: Assembly,
  exposureDefault: ToolExposure | undefined,
  reason: string,
  keepPacks?: ReadonlySet<string>,
): void {
  if (exposureDefault !== 'deferred') {
    return;
  }
  for (const [name, entry] of asm.registry) {
    if (entry.exposure === 'deferred') {
      continue;
    }
    const pack = packNameOf(entry.source);
    if (pack !== undefined && keepPacks?.has(pack) === true) {
      continue;
    }
    entry.exposure = 'deferred';
    asm.ex.deferred(name, 'tool', entry.source, reason);
  }
}
function applyExposureMap(
  asm: Assembly,
  exposure: Record<string, ToolExposure> | undefined,
  reason: string,
): void {
  for (const [name, next] of Object.entries(exposure ?? {})) {
    const entry = asm.registry.get(name);
    if (entry === undefined || entry.exposure === next) {
      continue;
    }
    entry.exposure = next;
    if (next === 'deferred') {
      asm.ex.deferred(name, 'tool', entry.source, reason);
    } else {
      asm.ex.granted(name, 'tool', entry.source, reason);
    }
  }
}
function applyMode(
  asm: Assembly,
  def: AgentDefinition,
  mode: ModeCapabilityFields | undefined,
): void {
  if (mode === undefined) {
    return;
  }
  for (const [name, assignment] of Object.entries(mode.packs ?? {})) {
    if (isOn(assignment) && !isOn(def.packs?.[name])) {
      asm.fatal.push(`mode "${mode.id}" enables pack "${name}" that the agent does not grant`);
    }
  }
  if (mode.tools === undefined) {
    applyExposureDefault(
      asm,
      mode.exposureDefault,
      `mode:${mode.id} exposureDefault`,
      preloadPacksOf(mode),
    );
    markModePreload(asm, mode);
  } else {
    applyModeToolAllowlist(asm, def, mode);
    applyExposureDefault(asm, mode.exposureDefault, `mode:${mode.id} exposureDefault`);
  }
  applyExposureMap(asm, mode.exposure, `mode:${mode.id} exposure override`);
  subtractModeLists(asm, mode);
}
function applyModeToolAllowlist(
  asm: Assembly,
  def: AgentDefinition,
  mode: ModeCapabilityFields,
): void {
  if (mode.tools === undefined) {
    return;
  }
  const allowed = toolAllowlistOf(mode.tools);
  const coreOn = isOn(def.packs?.[CORE_PACK]);
  const removed: { name: string; source: CapabilitySource }[] = [];
  for (const [name, entry] of asm.registry) {
    if (isToolAllowed(allowed, name)) {
      continue;
    }
    if (isModeDiscoveryTool(name) || isToolAllowlistExempt(name, entry.source, coreOn)) {
      continue;
    }
    removed.push({ name, source: entry.source });
  }
  for (const { name, source } of removed) {
    asm.registry.delete(name);
    asm.ex.disabled(name, 'tool', source, `mode:${mode.id} tools`);
  }
}
function preloadPacksOf(mode: ModeCapabilityFields): ReadonlySet<string> | undefined {
  const preload = mode.packs;
  if (preload === undefined) {
    return undefined;
  }
  const names = Object.entries(preload)
    .filter(([, assignment]) => isOn(assignment))
    .map(([name]) => name);
  return names.length > 0 ? new Set(names) : undefined;
}
function markModePreload(asm: Assembly, mode: ModeCapabilityFields): void {
  const preload = mode.packs;
  if (preload === undefined || Object.keys(preload).length === 0) {
    return;
  }
  for (const [name, entry] of asm.registry) {
    const pack = packNameOf(entry.source);
    if (pack === undefined || isOn(preload[pack]) || entry.exposure === 'deferred') {
      continue;
    }
    entry.exposure = 'deferred';
    asm.ex.droppedByMode(name, 'tool', entry.source, `mode:${mode.id} preload`);
  }
}
function subtractModeLists(asm: Assembly, mode: ModeCapabilityFields): void {
  for (const name of (mode.disabledTools ?? []).map(resolveToolAlias)) {
    if (isModeDiscoveryTool(name)) {
      continue;
    }
    const entry = asm.registry.get(name);
    if (entry === undefined) {
      continue;
    }
    asm.registry.delete(name);
    asm.ex.disabled(name, 'tool', entry.source, `mode:${mode.id} disabledTools`);
  }
}
function applyToolPolicy(asm: Assembly, policy: CapabilityToolPolicy | undefined): void {
  if (policy === undefined) {
    return;
  }
  const denyPacks = new Set(policy.denyPacks ?? []);
  const denyTools = new Set(policy.denyTools ?? []);
  const denyGroups = new Set(policy.denyGroups ?? []);
  const reason = policy.reason ?? 'tool policy';
  for (const [name, entry] of asm.registry) {
    const pack = packNameOf(entry.source);
    const denied =
      (pack !== undefined && denyPacks.has(pack)) ||
      denyTools.has(name) ||
      (entry.def.group !== undefined && denyGroups.has(entry.def.group)) ||
      (policy.denyInteractive === true && entry.def.interactive === true);
    if (!denied) {
      continue;
    }
    asm.registry.delete(name);
    asm.ex.deniedByUniverse(name, 'tool', entry.source, reason);
  }
}
function applySandbox(asm: Assembly, universe: CapabilityUniverse): void {
  if (universe.sandbox !== true) {
    return;
  }
  for (const [name, entry] of asm.registry) {
    if (entry.def.group === 'agents') {
      asm.registry.delete(name);
      asm.ex.deniedByUniverse(name, 'tool', entry.source, 'spawn sandbox');
      continue;
    }
    if (entry.def.interactive === true) {
      asm.registry.delete(name);
      asm.ex.deniedByUniverse(name, 'tool', entry.source, INTERACTIVE_HIDDEN_REASON);
    }
  }
}
function applyDeniedOps(asm: Assembly, universe: CapabilityUniverse): void {
  const permissions = universe.permissions;
  if (permissions === undefined) {
    return;
  }
  for (const [name, entry] of asm.registry) {
    const denied = (entry.def.operations ?? []).find((op) => permissions[op] === 'deny');
    if (denied === undefined) {
      continue;
    }
    asm.registry.delete(name);
    asm.ex.deniedByPermission(name, 'tool', entry.source, deniedOpReason(denied));
  }
}
function applyToolAllowlist(asm: Assembly, def: AgentDefinition): void {
  const listed = def.tools;
  if (listed === undefined) {
    return;
  }
  const allowed = toolAllowlistOf(listed);
  const coreOn = isOn(def.packs?.[CORE_PACK]);
  const removed: { name: string; source: CapabilitySource }[] = [];
  for (const [name, entry] of asm.registry) {
    if (isToolAllowed(allowed, name)) {
      continue;
    }
    if (isToolAllowlistExempt(name, entry.source, coreOn)) {
      continue;
    }
    removed.push({ name, source: entry.source });
  }
  for (const { name, source } of removed) {
    asm.registry.delete(name);
    asm.ex.disabled(name, 'tool', source, TOOLS_ALLOWLIST_REASON);
  }
}
function grantCoreServices(
  asm: Assembly,
  def: AgentDefinition,
  universe: CapabilityUniverse,
  packOutputs: PackRunOutput[],
): void {
  const coreOn = isOn(def.packs?.[CORE_PACK]);
  const hasDeferred = [...asm.registry.values()].some((entry) => entry.exposure === 'deferred');
  const hasSkills =
    (def.skills?.length ?? 0) > 0 ||
    (def.modeSkills?.length ?? 0) > 0 ||
    packOutputs.some((out) => out.skills.length > 0);
  const services: ToolDefinition[] = [];
  if (coreOn || hasDeferred) {
    services.push(universe.makeLoadTools(asm.registry));
  }
  const skillsEnabled = universe.skillsEnabled !== false;
  if (skillsEnabled && universe.skillsV2 === true && universe.makeLoadSkill !== undefined) {
    services.push(...universe.makeLoadSkill(packOutputs));
    const openAccess = universe.skillsPolicy !== 'restricted';
    services.push(
      createSkillsListTool(
        effectiveSkillRegistry(def, universe.fsSkills, packOutputs, { openAccess }),
      ),
    );
  } else if (skillsEnabled && (coreOn || hasSkills) && universe.makeLoadSkill !== undefined) {
    services.push(...universe.makeLoadSkill(packOutputs));
  }
  if (services.length === 0) {
    return;
  }
  const source: CapabilitySource = `${PACK_PREFIX}${CORE_PACK}`;
  for (const service of services) {
    asm.registry.set(service.name, {
      def: { ...service, source },
      exposure: service.exposure ?? 'direct',
      source,
    });
    asm.ex.granted(service.name, 'tool', source, 'core services');
  }
}
type PackDeclarations = Record<string, PackAssignment | null>;
function declaredPacks(def: AgentDefinition): PackDeclarations {
  return { ...(def.packs ?? {}), ...(def.packDeclarations ?? {}) };
}
function packIssuesOf(def: AgentDefinition): Map<string, string> {
  const issues = new Map<string, string>();
  for (const issue of def.packConfigIssues ?? []) {
    if (issue.pack !== null) {
      issues.set(issue.pack, issue.reason);
    }
  }
  return issues;
}
function buildPackAvailability(
  def: AgentDefinition,
  universe: CapabilityUniverse,
  layer: PackLayer,
): Map<string, PackAvailability> {
  const packs = new Map<string, PackAvailability>();
  const issues = packIssuesOf(def);
  for (const [name, assignment] of Object.entries(declaredPacks(def))) {
    if (!isOn(assignment)) {
      packs.set(name, issues.has(name) ? 'misconfigured' : 'owner-disabled');
      continue;
    }
    packs.set(
      name,
      layer.registered.has(name) && layer.outputs.has(name) ? 'enabled' : 'runtime-unavailable',
    );
  }
  for (const reg of universe.registrations) {
    if (!packs.has(reg.pack.name)) {
      packs.set(reg.pack.name, 'not-granted');
    }
  }
  return packs;
}
function mapToolPacks(registrations: PackRegistration[]): Map<string, string> {
  const toolPacks = new Map<string, string>();
  for (const reg of registrations) {
    for (const meta of reg.pack.meta.tools) {
      if (!toolPacks.has(meta.name)) {
        toolPacks.set(meta.name, reg.pack.name);
      }
    }
  }
  return toolPacks;
}
function buildBoundaries(
  def: AgentDefinition,
  universe: CapabilityUniverse,
  layer: PackLayer,
  asm: Assembly,
  packs: ReadonlyMap<string, PackAvailability>,
): CapabilityBoundaries {
  const tools = new Map<string, ToolAvailability>();
  const toolReasons = new Map<string, string>();
  for (const reg of universe.registrations) {
    const availability = toolStatusOfPack(packs.get(reg.pack.name));
    for (const meta of reg.pack.meta.tools) {
      if (!tools.has(meta.name)) {
        tools.set(meta.name, availability);
      }
    }
  }
  for (const entry of asm.ex.entries) {
    if (entry.kind === 'tool') {
      const availability = toolStatusOfExplain(entry);
      tools.set(entry.item, availability);
      if (availability === 'owner-disabled' || availability === 'not-granted') {
        toolReasons.set(entry.item, entry.reason);
      }
    }
  }
  applyAllowlistToBoundaries(def, tools, asm, toolReasons);
  for (const [name, entry] of asm.registry) {
    tools.set(name, entry.exposure === 'deferred' ? 'deferred' : 'available');
  }
  for (const name of [...toolReasons.keys()]) {
    const withheld = tools.get(name);
    if (withheld !== 'owner-disabled' && withheld !== 'not-granted') {
      toolReasons.delete(name);
    }
  }
  return {
    packs,
    tools,
    skills: buildSkillBoundaries(def, universe, layer.enabled, packs, asm),
    toolReasons,
    ...(universe.modeSource !== undefined ? { modeSource: universe.modeSource } : {}),
  };
}
function applyAllowlistToBoundaries(
  def: AgentDefinition,
  tools: Map<string, ToolAvailability>,
  asm: Assembly,
  toolReasons: Map<string, string>,
): void {
  const listed = def.tools;
  if (listed === undefined) {
    return;
  }
  const allowed = toolAllowlistOf(listed);
  const coreOn = isOn(def.packs?.[CORE_PACK]);
  for (const [name, availability] of tools) {
    if (availability !== 'available' && availability !== 'deferred') {
      continue;
    }
    if (isToolAllowed(allowed, name)) {
      continue;
    }
    if (isToolAllowlistExempt(name, asm.registry.get(name)?.source, coreOn)) {
      continue;
    }
    tools.set(name, 'owner-disabled');
    toolReasons.set(name, TOOLS_ALLOWLIST_REASON);
  }
}
function buildSkillBoundaries(
  def: AgentDefinition,
  universe: CapabilityUniverse,
  enabled: PackRunOutput[],
  packs: ReadonlyMap<string, PackAvailability>,
  asm: Assembly,
): Map<string, SkillAvailability> {
  const skills = new Map<string, SkillAvailability>();
  for (const name of def.skills ?? []) {
    skills.set(name, 'available');
  }
  for (const reg of universe.registrations) {
    const availability = skillStatusOfPack(packs.get(reg.pack.name));
    for (const name of reg.pack.meta.skills) {
      if (!skills.has(name)) {
        skills.set(name, availability);
      }
    }
  }
  for (const out of enabled) {
    for (const skill of out.skills) {
      skills.set(skill.name, 'available');
    }
  }
  for (const entry of asm.ex.entries) {
    if (entry.kind === 'skill') {
      skills.set(entry.item, skillStatusOfExplain(entry));
    }
  }
  return skills;
}
function skillStatusOfExplain(entry: ExplainEntry): SkillAvailability {
  switch (entry.status) {
    case 'granted':
    case 'overrode-host':
    case 'deferred':
      return 'available';
    case 'denied-by-universe':
      return entry.reason === 'not in agent skills allowlist' ? 'owner-disabled' : 'not-granted';
    case 'misconfigured':
      return 'misconfigured';
    case 'runtime-unavailable':
      return 'runtime-unavailable';
    case 'disabled':
    case 'dropped-by-mode':
    case 'denied-by-permission':
      return 'owner-disabled';
  }
}
function toolStatusOfPack(availability: PackAvailability | undefined): ToolAvailability {
  switch (availability) {
    case 'enabled':
      return 'available';
    case 'owner-disabled':
      return 'owner-disabled';
    case 'not-granted':
      return 'not-granted';
    case 'runtime-unavailable':
      return 'runtime-unavailable';
    case 'misconfigured':
      return 'misconfigured';
    case undefined:
      return 'not-granted';
  }
}
function skillStatusOfPack(availability: PackAvailability | undefined): SkillAvailability {
  switch (availability) {
    case 'enabled':
      return 'available';
    case 'owner-disabled':
      return 'owner-disabled';
    case 'not-granted':
      return 'not-granted';
    case 'runtime-unavailable':
      return 'runtime-unavailable';
    case 'misconfigured':
      return 'misconfigured';
    case undefined:
      return 'not-granted';
  }
}
function toolStatusOfExplain(entry: ExplainEntry): ToolAvailability {
  switch (entry.status) {
    case 'granted':
    case 'overrode-host':
      return 'available';
    case 'deferred':
      return 'deferred';
    case 'disabled':
      return 'owner-disabled';
    case 'dropped-by-mode':
      return entry.reason.endsWith(' preload') ? 'deferred' : 'owner-disabled';
    case 'denied-by-permission':
      return 'permission-denied';
    case 'denied-by-universe':
      if (entry.reason === INTERACTIVE_HIDDEN_REASON || entry.reason === 'spawn sandbox') {
        return 'runtime-unavailable';
      }
      return 'not-granted';
    case 'misconfigured':
      return 'misconfigured';
    case 'runtime-unavailable':
      return 'runtime-unavailable';
  }
}
function reportMissingRequestedTools(
  asm: Assembly,
  def: AgentDefinition,
  boundaries: CapabilityBoundaries,
): void {
  if (def.tools === undefined) {
    return;
  }
  for (const name of new Set(def.tools)) {
    if (asm.registry.has(name) || asm.registry.has(resolveToolAlias(name))) {
      continue;
    }
    if (hasAbsentToolExplain(asm.ex.entries, name)) {
      continue;
    }
    const availability = toolAvailabilityOf(boundaries, name);
    if (availability === undefined || availability === 'available' || availability === 'deferred') {
      asm.fatal.push(`tool "${name}" is requested by the agent but no granted source provides it`);
      continue;
    }
    const reason = toolAvailabilityReason(availability);
    const source = 'agent tools list';
    if (availability === 'permission-denied') {
      asm.ex.deniedByPermission(name, 'tool', source, reason);
    } else if (availability === 'runtime-unavailable') {
      asm.ex.deniedByUniverse(name, 'tool', source, reason);
    } else if (availability === 'misconfigured') {
      asm.ex.misconfigured(name, 'tool', source, reason);
    } else {
      asm.ex.disabled(name, 'tool', source, reason);
    }
  }
}
function hasAbsentToolExplain(entries: ExplainEntry[], name: string): boolean {
  const alias = resolveToolAlias(name);
  return entries.some(
    (entry) =>
      entry.kind === 'tool' &&
      (entry.item === name || entry.item === alias) &&
      entry.status !== 'granted' &&
      entry.status !== 'deferred' &&
      entry.status !== 'overrode-host',
  );
}
function filteredDiscover(
  def: AgentDefinition,
  universe: CapabilityUniverse,
  packs: ReadonlyMap<string, PackAvailability>,
  toolPacks: ReadonlyMap<string, string>,
): ((name: string) => ToolDefinition | undefined) | undefined {
  const discover = universe.discoverTool;
  if (discover === undefined) {
    return undefined;
  }
  const blocked = new Set((def.disallowedTools ?? []).map(resolveToolAlias));
  const modeBlocked = new Set((universe.mode?.disabledTools ?? []).map(resolveToolAlias));
  const modeAllowed =
    universe.mode?.tools === undefined ? undefined : toolAllowlistOf(universe.mode.tools);
  const allowed = def.tools === undefined ? undefined : toolAllowlistOf(def.tools);
  const allowedServers = new Set(def.mcpServers ?? []);
  const permissions = universe.permissions;
  const coreOn = isOn(def.packs?.[CORE_PACK]);
  return (name) => {
    const found = discover(name);
    if (found === undefined) {
      return undefined;
    }
    const toolName = found.name;
    const alias = resolveToolAlias(toolName);
    const pack = toolPacks.get(toolName);
    if (
      pack !== undefined &&
      universe.baseRegistry.get(toolName) === undefined &&
      packs.get(pack) !== 'enabled'
    ) {
      return undefined;
    }
    if (blocked.has(toolName) || blocked.has(alias) || modeBlocked.has(toolName)) {
      return undefined;
    }
    if (
      modeAllowed !== undefined &&
      !isToolAllowed(modeAllowed, toolName) &&
      !isToolAllowlistExempt(toolName, 'host', coreOn)
    ) {
      return undefined;
    }
    if (
      allowed !== undefined &&
      !isToolAllowed(allowed, toolName) &&
      !isToolAllowlistExempt(toolName, 'host', coreOn)
    ) {
      return undefined;
    }
    const policy = universe.toolPolicy;
    if (
      policy !== undefined &&
      ((policy.denyGroups?.includes(found.group ?? '') ?? false) ||
        (policy.denyTools?.includes(toolName) ?? false) ||
        (policy.denyPacks?.some((name) => pack === name) ?? false) ||
        (policy.denyInteractive === true && found.interactive === true))
    ) {
      return undefined;
    }
    if (universe.sandbox === true && (found.group === 'agents' || found.interactive === true)) {
      return undefined;
    }
    if (
      permissions !== undefined &&
      (found.operations ?? []).some((op) => permissions[op] === 'deny')
    ) {
      return undefined;
    }
    if (found.operations?.includes('mcp') === true) {
      const server = found.group;
      if (server !== undefined && !allowedServers.has(server)) {
        return undefined;
      }
    }
    return found;
  };
}
