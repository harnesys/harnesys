import type { AgentChangeDiff } from 'harnesys';
import {
  agentChangeHumanizeKey,
  agentChangeIsRecord,
  agentChangeRecordOf,
  agentChangeStringList,
  agentChangeValuesEqual,
} from './helpers.ts';
import type {
  AgentChangeField,
  AgentChangeFieldKind,
  AgentChangeListDelta,
  AgentChangeRecordEntry,
} from './types.ts';

const FIELD_ORDER = [
  'toolsJson',
  'tools',
  'modesJson',
  'modes',
  'permissionsJson',
  'permissions',
  'budgetJson',
  'budget',
  'defaultModeId',
  'modeId',
  'runMode',
  'exposureJson',
  'exposureDefault',
  'sharedSourceIds',
  'sharedSourcePaths',
  'sourceLevels',
  'skills',
  'mcpServers',
  'enabledPlugins',
  'secretNames',
  'workspace',
  'name',
  'description',
];

const FIELD_LABELS: Record<string, string> = {
  toolsJson: 'Tools',
  tools: 'Tools',
  modesJson: 'Modes',
  modes: 'Modes',
  permissionsJson: 'Permissions',
  permissions: 'Permissions',
  budgetJson: 'Budget',
  budget: 'Budget',
  defaultModeId: 'Mode',
  modeId: 'Mode',
  runMode: 'Thread mode',
  exposureJson: 'Tool exposure',
  exposureDefault: 'Default exposure',
  sharedSourceIds: 'Shared sources',
  sharedSourcePaths: 'Shared sources',
  sourceLevels: 'Source levels',
  skills: 'Skills',
  mcpServers: 'MCP servers',
  enabledPlugins: 'Plugins',
  secretNames: 'Secrets',
  workspace: 'Thread workspace',
  name: 'Name',
  description: 'Description',
};

const FIELD_KINDS: Record<string, AgentChangeFieldKind> = {
  toolsJson: 'tools',
  tools: 'tools',
  modesJson: 'modes',
  modes: 'modes',
  permissionsJson: 'permissions',
  permissions: 'permissions',
  budgetJson: 'budget',
  budget: 'budget',
  defaultModeId: 'mode',
  modeId: 'mode',
  runMode: 'mode',
  exposureJson: 'exposure',
  exposureDefault: 'mode',
  sharedSourceIds: 'sources',
  sharedSourcePaths: 'sources',
  sourceLevels: 'source-levels',
  skills: 'list',
  mcpServers: 'list',
  enabledPlugins: 'plugins',
  secretNames: 'list',
  workspace: 'workspace',
};

export function agentChangeFields(diff: AgentChangeDiff): AgentChangeField[] {
  const keys = Object.keys(diff).filter((key) => diff[key] !== undefined);
  const hasTools = keys.includes('toolsJson') || keys.includes('tools');
  const visible = keys.filter(
    (key) => !(hasTools && (key === 'capabilitiesJson' || key === 'capabilitiesExplicit')),
  );
  const rank = (key: string): number => {
    const index = FIELD_ORDER.indexOf(key);
    return index === -1 ? FIELD_ORDER.length : index;
  };
  return visible
    .sort((left, right) => rank(left) - rank(right) || left.localeCompare(right))
    .map((key) => ({
      key,
      label: FIELD_LABELS[key] ?? agentChangeHumanizeKey(key),
      kind: FIELD_KINDS[key] ?? 'scalar',
      before: diff[key]?.before,
      after: diff[key]?.after,
    }));
}

export function agentChangeListDelta(before: unknown, after: unknown): AgentChangeListDelta {
  const beforeList = agentChangeStringList(before);
  const afterList = agentChangeStringList(after);
  return {
    added: afterList.filter((item) => !beforeList.includes(item)),
    removed: beforeList.filter((item) => !afterList.includes(item)),
  };
}

export function agentChangeRecordChanges(
  before: unknown,
  after: unknown,
): AgentChangeRecordEntry[] {
  const beforeMap = agentChangeRecordOf(before);
  const afterMap = agentChangeRecordOf(after);
  const keys = [...new Set([...Object.keys(beforeMap), ...Object.keys(afterMap)])].sort();
  return keys
    .filter((key) => !agentChangeValuesEqual(beforeMap[key], afterMap[key]))
    .map((key) => ({ key, before: beforeMap[key], after: afterMap[key] }));
}

export function agentChangeWorkspaceText(value: unknown): string {
  if (!agentChangeIsRecord(value)) {
    return 'Unset';
  }
  const record = value as { ref?: unknown; branch?: unknown };
  const label = workspaceRefLabel(record.ref);
  return typeof record.branch === 'string' && record.branch.length > 0
    ? `${label} @ ${record.branch}`
    : label;
}

export function agentChangeDisplayValue(value: unknown): string {
  if (value === null || value === undefined) {
    return 'Not set';
  }
  if (typeof value === 'string') {
    return value.length === 0 ? 'Empty' : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) {
    return value.join(', ');
  }
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

function workspaceRefLabel(value: unknown): string {
  if (!agentChangeIsRecord(value)) {
    return 'Thread directory';
  }
  const subpath = typeof value.subpath === 'string' ? `/${value.subpath}` : '';
  if (value.kind === 'folder' && typeof value.path === 'string') {
    return `${value.path}${subpath}`;
  }
  if (value.kind === 'source' && typeof value.sourceId === 'string') {
    return `Source ${value.sourceId}${subpath}`;
  }
  if (value.kind === 'worktree' && typeof value.worktreeId === 'string') {
    return `Worktree ${value.worktreeId}${subpath}`;
  }
  if (value.kind === 'inherit') {
    return 'Agent default workspace';
  }
  return 'Thread directory';
}
