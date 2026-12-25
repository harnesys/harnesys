import {
  type AgentBudget,
  type AgentChangeDiff,
  type AgentDeadRef,
  type AgentGrant,
  type CapabilityDelta,
  isToolPolicyKey,
  type PermissionGate,
  type PermissionMap,
  parseToolPolicyKey,
  type ToolExposure,
} from 'harnesys';

export interface AgentSnapshotTool {
  name: string;
  exposure: ToolExposure;
}

export interface AgentSnapshotMode {
  id: string;
  name: string;
  source: 'agent' | 'preset';
}

export interface AgentSnapshotModeProfile {
  id: string;
  tools: readonly AgentSnapshotTool[];
  skills: readonly string[];
  permissions: PermissionMap;
}

export interface AgentCapabilitySnapshot {
  tools: readonly AgentSnapshotTool[];
  permissions: PermissionMap;
  skills: readonly string[];
  budget: AgentBudget | null;
  sourceIds: readonly string[];
  sourceLevels: Readonly<Record<string, 'read' | 'edit'>>;
  secretNames: readonly string[];
  mcpServers: readonly string[];
  enabledPlugins: Readonly<Record<string, boolean>>;
  modeId: string | null;
  mode: AgentSnapshotMode | null;
  exposureDefault: ToolExposure;
  grants: readonly AgentGrant[];
  deadRefs: readonly AgentDeadRef[];
  unverifiedTools: readonly string[];
  modeProfiles: readonly AgentSnapshotModeProfile[];
}

const PERMISSION_SEVERITY: Record<PermissionGate, number> = {
  allow: 0,
  ask: 1,
  deny: 2,
};

const BUDGET_LIMITS = ['maxSteps', 'maxTokens', 'deadlineMs'] as const;

type DefaultGateLookup = ReadonlyMap<string, PermissionGate>;

function defaultGatesOf(grants: readonly AgentGrant[]): DefaultGateLookup {
  const out = new Map<string, PermissionGate>();
  for (const grant of grants) {
    if (!out.has(grant.name)) {
      out.set(grant.name, grant.gate);
    }
  }
  return out;
}

function effectivePolicyGate(
  permissions: PermissionMap,
  defaults: DefaultGateLookup | undefined,
  key: string,
): PermissionGate {
  const explicit = permissions[key];
  if (explicit !== undefined) {
    return explicit;
  }
  const parsed = parseToolPolicyKey(key);
  if (parsed !== undefined) {
    const toolDefault = defaults?.get(parsed.tool);
    if (toolDefault !== undefined) {
      return toolDefault;
    }
  }
  return 'ask';
}

function escalatedPermissionsOf(
  before: PermissionMap,
  after: PermissionMap,
  beforeDefaults?: DefaultGateLookup,
  afterDefaults?: DefaultGateLookup,
): string[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const escalated: string[] = [];
  for (const key of keys) {
    if (!isToolPolicyKey(key)) {
      continue;
    }
    const previous = effectivePolicyGate(before, beforeDefaults, key);
    const next = effectivePolicyGate(after, afterDefaults, key);
    if (PERMISSION_SEVERITY[next] < PERMISSION_SEVERITY[previous]) {
      escalated.push(key);
    }
  }
  return escalated.sort();
}

function expandedBudgetFieldsOf(before: AgentBudget | null, after: AgentBudget | null): string[] {
  const expanded: string[] = [];
  for (const limit of BUDGET_LIMITS) {
    const previous = before?.[limit];
    if (previous === undefined) {
      continue;
    }
    const next = after?.[limit];
    if (next === undefined || next > previous) {
      expanded.push(limit);
    }
  }
  if ((before?.policy ?? 'ask') !== 'error' && after?.policy === 'error') {
    expanded.push('policy');
  }
  if ((after?.extendDefaultPct ?? 0) > (before?.extendDefaultPct ?? 0)) {
    expanded.push('extendDefaultPct');
  }
  return expanded;
}

function setDifference(left: readonly string[], right: readonly string[]): string[] {
  const rightSet = new Set(right);
  return left.filter((item) => !rightSet.has(item));
}

function upgradedSourceLevelsOf(
  before: Readonly<Record<string, 'read' | 'edit'>>,
  after: Readonly<Record<string, 'read' | 'edit'>>,
): string[] {
  const upgraded: string[] = [];
  for (const sourceId of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if ((before[sourceId] ?? 'edit') === 'read' && (after[sourceId] ?? 'edit') === 'edit') {
      upgraded.push(sourceId);
    }
  }
  return upgraded.sort();
}

function enabledPluginNamesOf(plugins: Readonly<Record<string, boolean>>): string[] {
  return Object.entries(plugins)
    .filter(([, enabled]) => enabled)
    .map(([name]) => name)
    .sort();
}

function pluginsEnabledOf(
  before: Readonly<Record<string, boolean>>,
  after: Readonly<Record<string, boolean>>,
): string[] {
  return enabledPluginNamesOf(after).filter((name) => before[name] !== true);
}

interface CapabilityView {
  tools: readonly AgentSnapshotTool[];
  permissions: PermissionMap;
  skills: readonly string[];
}

const EMPTY_CAPABILITY_VIEW: CapabilityView = { tools: [], permissions: {}, skills: [] };

export function capabilityDeltaOf(
  before: AgentCapabilitySnapshot,
  after: AgentCapabilitySnapshot,
): CapabilityDelta {
  const beforeDefaults = defaultGatesOf(before.grants);
  const afterDefaults = defaultGatesOf(after.grants);
  const deltas: CapabilityDelta[] = [
    agentCapabilityDeltaOf(before, after, beforeDefaults, afterDefaults),
  ];
  for (const modeId of modeProfileIdsOf(before, after)) {
    deltas.push(
      modeDeltaOf(
        profileViewOf(before, modeId),
        profileViewOf(after, modeId),
        beforeDefaults,
        afterDefaults,
      ),
    );
  }
  return mergeCapabilityDeltas(deltas, before.modeId !== after.modeId);
}

/**
 * The agent capability view a run gets in one mode. A mode without a captured profile (a preset or
 * a binding that no longer resolves) contributes no tools, skills or permissions.
 */
export function capabilitySnapshotInMode(
  snapshot: AgentCapabilitySnapshot,
  modeId: string,
): AgentCapabilitySnapshot {
  const profile = snapshot.modeProfiles.find((entry) => entry.id === modeId);
  return {
    ...snapshot,
    tools: profile?.tools ?? [],
    skills: profile?.skills ?? [],
    permissions: profile?.permissions ?? {},
    modeId,
  };
}

function agentCapabilityDeltaOf(
  before: AgentCapabilitySnapshot,
  after: AgentCapabilitySnapshot,
  beforeDefaults: DefaultGateLookup,
  afterDefaults: DefaultGateLookup,
): CapabilityDelta {
  return {
    ...modeDeltaOf(before, after, beforeDefaults, afterDefaults),
    budgetExpanded: expandedBudgetFieldsOf(before.budget, after.budget),
    sourcesAdded: setDifference(after.sourceIds, before.sourceIds).sort(),
    sourceLevelsUpgraded: upgradedSourceLevelsOf(before.sourceLevels, after.sourceLevels),
    secretsAdded: setDifference(after.secretNames, before.secretNames).sort(),
    pluginsEnabled: pluginsEnabledOf(before.enabledPlugins, after.enabledPlugins),
    mcpServersAdded: setDifference(after.mcpServers, before.mcpServers).sort(),
    modeChanged: before.modeId !== after.modeId,
  };
}

function modeDeltaOf(
  before: CapabilityView,
  after: CapabilityView,
  beforeDefaults?: DefaultGateLookup,
  afterDefaults?: DefaultGateLookup,
): CapabilityDelta {
  const beforeTools = new Map(before.tools.map((tool) => [tool.name, tool.exposure]));
  const afterTools = new Map(after.tools.map((tool) => [tool.name, tool.exposure]));
  const directAdded: string[] = [];
  for (const [name, exposure] of afterTools) {
    if (exposure !== 'direct') {
      continue;
    }
    const previous = beforeTools.get(name);
    if (previous === undefined || previous === 'deferred') {
      directAdded.push(name);
    }
  }
  return {
    added: setDifference([...afterTools.keys()], [...beforeTools.keys()]).sort(),
    removed: setDifference([...beforeTools.keys()], [...afterTools.keys()]).sort(),
    directAdded: directAdded.sort(),
    permissionsEscalated: escalatedPermissionsOf(
      before.permissions,
      after.permissions,
      beforeDefaults,
      afterDefaults,
    ),
    skillsAdded: setDifference(after.skills, before.skills).sort(),
    budgetExpanded: [],
    sourcesAdded: [],
    sourceLevelsUpgraded: [],
    secretsAdded: [],
    pluginsEnabled: [],
    mcpServersAdded: [],
    modeChanged: false,
  };
}

function modeProfileIdsOf(
  before: AgentCapabilitySnapshot,
  after: AgentCapabilitySnapshot,
): string[] {
  return [
    ...new Set([
      ...before.modeProfiles.map((profile) => profile.id),
      ...after.modeProfiles.map((profile) => profile.id),
    ]),
  ].sort();
}

function profileViewOf(snapshot: AgentCapabilitySnapshot, modeId: string): CapabilityView {
  return snapshot.modeProfiles.find((profile) => profile.id === modeId) ?? EMPTY_CAPABILITY_VIEW;
}

function mergeCapabilityDeltas(
  deltas: readonly CapabilityDelta[],
  modeChanged: boolean,
): CapabilityDelta {
  const union = (pick: (delta: CapabilityDelta) => readonly string[]): string[] => [
    ...new Set(deltas.flatMap(pick)),
  ];
  return {
    added: union((delta) => delta.added),
    removed: union((delta) => delta.removed),
    directAdded: union((delta) => delta.directAdded),
    permissionsEscalated: union((delta) => delta.permissionsEscalated),
    skillsAdded: union((delta) => delta.skillsAdded),
    budgetExpanded: union((delta) => delta.budgetExpanded),
    sourcesAdded: union((delta) => delta.sourcesAdded),
    sourceLevelsUpgraded: union((delta) => delta.sourceLevelsUpgraded),
    secretsAdded: union((delta) => delta.secretsAdded),
    pluginsEnabled: union((delta) => delta.pluginsEnabled),
    mcpServersAdded: union((delta) => delta.mcpServersAdded),
    modeChanged,
  };
}

export interface LastSelfAppliedChange {
  id: string;
  diff: AgentChangeDiff;
}

export function selfRevertOf(
  lastApplied: LastSelfAppliedChange,
  candidateDiff: AgentChangeDiff,
  currentValues: Record<string, unknown>,
  deepEqual: (left: unknown, right: unknown) => boolean,
): string | null {
  const candidateFields = Object.keys(candidateDiff);
  if (candidateFields.length !== Object.keys(lastApplied.diff).length) {
    return null;
  }
  for (const field of candidateFields) {
    const candidate = candidateDiff[field];
    const previous = lastApplied.diff[field];
    if (candidate === undefined || previous === undefined) {
      return null;
    }
    if (!deepEqual(candidate.after, previous.before)) {
      return null;
    }
    if (!deepEqual(currentValues[field], previous.after)) {
      return null;
    }
  }
  return lastApplied.id;
}

export function isExpansion(delta: CapabilityDelta): boolean {
  return (
    delta.added.length > 0 ||
    delta.directAdded.length > 0 ||
    delta.permissionsEscalated.length > 0 ||
    delta.skillsAdded.length > 0 ||
    delta.budgetExpanded.length > 0 ||
    delta.sourcesAdded.length > 0 ||
    delta.sourceLevelsUpgraded.length > 0 ||
    delta.secretsAdded.length > 0 ||
    delta.pluginsEnabled.length > 0 ||
    delta.mcpServersAdded.length > 0
  );
}
