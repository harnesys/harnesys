import {
  agentChangeDisplayValue,
  agentChangeListDelta,
  agentChangeRecordChanges,
} from './fields.ts';
import {
  agentChangeHumanizeKey,
  agentChangeIsRecord,
  agentChangeRecordOf,
  agentChangeValuesEqual,
} from './helpers.ts';
import type {
  AgentChangeBudgetChange,
  AgentChangeExposureChange,
  AgentChangeModeChange,
  AgentChangeModeField,
  AgentChangeModeKind,
  AgentChangePluginChange,
  AgentChangeSourceLevelChange,
} from './types.ts';

const BUDGET_KEYS = [
  'maxSteps',
  'maxTokens',
  'deadlineMs',
  'policy',
  'warnAtSteps',
  'closeOnExhaustion',
  'extendDefaultPct',
];

const BUDGET_LABELS: Record<string, string> = {
  maxSteps: 'Step limit',
  maxTokens: 'Token limit',
  deadlineMs: 'Time limit',
  policy: 'When exhausted',
  warnAtSteps: 'Warn at',
  closeOnExhaustion: 'Close run',
  extendDefaultPct: 'Default extension',
};

const MODE_FIELD_LABELS: Record<string, string> = {
  name: 'Name',
  description: 'Description',
  instructions: 'Instructions',
  tools: 'Tools',
  disabledTools: 'Disabled tools',
  skills: 'Skills',
  permissions: 'Permissions',
  exposure: 'Exposure',
  exposureDefault: 'Default exposure',
  packs: 'Packs',
};

interface ParsedMode {
  id: string;
  name: string;
  description: string | null;
  instructions: string | null;
  raw: Record<string, unknown>;
}

export function agentChangeModeChanges(
  before: unknown,
  after: unknown,
): AgentChangeModeChange[] | null {
  const beforeModes = parseModes(before);
  const afterModes = parseModes(after);
  if (beforeModes === null || afterModes === null) {
    return null;
  }
  const beforeById = new Map(beforeModes.map((mode) => [mode.id, mode]));
  const afterById = new Map(afterModes.map((mode) => [mode.id, mode]));
  const changes: AgentChangeModeChange[] = [];
  for (const [id, mode] of afterById) {
    const previous = beforeById.get(id);
    if (previous === undefined) {
      changes.push(modeChange('added', mode, []));
      continue;
    }
    const fields = changedModeFields(previous.raw, mode.raw);
    if (fields.length > 0) {
      changes.push(modeChange('changed', mode, fields));
    }
  }
  for (const [id, mode] of beforeById) {
    if (!afterById.has(id)) {
      changes.push(modeChange('removed', mode, []));
    }
  }
  return changes;
}

export function agentChangeSourceLevelChanges(
  before: unknown,
  after: unknown,
): AgentChangeSourceLevelChange[] {
  return agentChangeRecordChanges(before, after).map((entry) => ({
    source: entry.key,
    before: levelText(entry.before),
    after: levelText(entry.after),
  }));
}

export function agentChangePluginChanges(
  before: unknown,
  after: unknown,
): AgentChangePluginChange[] {
  return agentChangeRecordChanges(before, after).map((entry) => ({
    name: entry.key,
    before: entry.before === true,
    after: entry.after === true,
  }));
}

export function agentChangeBudgetChanges(
  before: unknown,
  after: unknown,
): AgentChangeBudgetChange[] {
  const beforeMap = agentChangeRecordOf(before);
  const afterMap = agentChangeRecordOf(after);
  const keys = [
    ...BUDGET_KEYS.filter((key) => key in beforeMap || key in afterMap),
    ...Object.keys({ ...beforeMap, ...afterMap })
      .filter((key) => !BUDGET_KEYS.includes(key))
      .sort(),
  ];
  const changes: AgentChangeBudgetChange[] = [];
  for (const key of keys) {
    const beforeValue = beforeMap[key];
    const afterValue = afterMap[key];
    if (agentChangeValuesEqual(beforeValue, afterValue)) {
      continue;
    }
    changes.push({
      label: BUDGET_LABELS[key] ?? agentChangeHumanizeKey(key),
      before: budgetValueText(key, beforeValue),
      after: budgetValueText(key, afterValue),
    });
  }
  return changes;
}

export function agentChangeExposureChanges(
  before: unknown,
  after: unknown,
): AgentChangeExposureChange[] {
  return agentChangeRecordChanges(before, after).map((entry) => ({
    tool: entry.key,
    before: exposureText(entry.before),
    after: exposureText(entry.after),
  }));
}

function modeChange(
  kind: AgentChangeModeKind,
  mode: ParsedMode,
  changes: AgentChangeModeField[],
): AgentChangeModeChange {
  return {
    kind,
    id: mode.id,
    name: mode.name,
    description: mode.description,
    instructions: mode.instructions,
    changes,
  };
}

function parseModes(value: unknown): ParsedMode[] | null {
  if (value === null || value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    return null;
  }
  const modes: ParsedMode[] = [];
  for (const item of value) {
    if (!agentChangeIsRecord(item) || typeof item.id !== 'string' || item.id.length === 0) {
      return null;
    }
    modes.push({
      id: item.id,
      name: typeof item.name === 'string' && item.name.trim().length > 0 ? item.name : item.id,
      description: typeof item.description === 'string' ? item.description : null,
      instructions: typeof item.instructions === 'string' ? item.instructions : null,
      raw: item,
    });
  }
  return modes;
}

function changedModeFields(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): AgentChangeModeField[] {
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (key) => key !== 'id' && !agentChangeValuesEqual(before[key], after[key]),
  );
  return keys.map((key) => ({
    label: MODE_FIELD_LABELS[key] ?? agentChangeHumanizeKey(key),
    value: modeFieldSummary(key, before[key], after[key]),
  }));
}

function modeFieldSummary(key: string, before: unknown, after: unknown): string {
  if (key === 'tools' || key === 'disabledTools' || key === 'skills') {
    return listDeltaSummary(before, after);
  }
  if (key === 'permissions' || key === 'exposure' || key === 'packs') {
    return mapDeltaSummary(before, after, key);
  }
  if (key === 'description' || key === 'instructions') {
    return 'Updated';
  }
  if (key === 'name') {
    return `${agentChangeDisplayValue(before)} → ${agentChangeDisplayValue(after)}`;
  }
  return `${truncateText(agentChangeDisplayValue(before), 80)} → ${truncateText(
    agentChangeDisplayValue(after),
    80,
  )}`;
}

function listDeltaSummary(before: unknown, after: unknown): string {
  const delta = agentChangeListDelta(before, after);
  const parts: string[] = [];
  if (delta.added.length > 0) {
    parts.push(`+${joinPreview(delta.added)}`);
  }
  if (delta.removed.length > 0) {
    parts.push(`−${joinPreview(delta.removed)}`);
  }
  return truncateText(parts.join(' · ') || 'Updated', 160);
}

function mapDeltaSummary(before: unknown, after: unknown, key: string): string {
  const entries = agentChangeRecordChanges(before, after);
  const items = entries.map(
    (entry) =>
      `${entry.key}: ${mapValueText(key, entry.before)} → ${mapValueText(key, entry.after)}`,
  );
  return truncateText(items.join(' · ') || 'Updated', 160);
}

function mapValueText(key: string, value: unknown): string {
  if (value === null || value === undefined) {
    return 'none';
  }
  if (key === 'exposure') {
    if (value === 'direct') {
      return 'Direct';
    }
    if (value === 'deferred') {
      return 'Deferred';
    }
  }
  return typeof value === 'string' ? value : agentChangeDisplayValue(value);
}

function joinPreview(items: readonly string[]): string {
  const shown = items.slice(0, 6);
  const suffix = items.length > shown.length ? ` +${items.length - shown.length} more` : '';
  return `${shown.join(', ')}${suffix}`;
}

function truncateText(text: string, limit: number): string {
  return text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;
}

function budgetValueText(key: string, value: unknown): string {
  if (value === null || value === undefined) {
    return 'Not set';
  }
  if (key === 'maxSteps' && typeof value === 'number') {
    return `${value} steps`;
  }
  if (key === 'maxTokens' && typeof value === 'number') {
    return `${value} tokens`;
  }
  if (key === 'deadlineMs' && typeof value === 'number') {
    return durationText(value);
  }
  if (key === 'warnAtSteps' && typeof value === 'number') {
    return `${value} steps`;
  }
  if (key === 'policy') {
    if (value === 'ask') {
      return 'Ask when exhausted';
    }
    if (value === 'error') {
      return 'Stop when exhausted';
    }
  }
  if (key === 'closeOnExhaustion') {
    return value === true ? 'Yes' : 'No';
  }
  if (key === 'extendDefaultPct' && typeof value === 'number') {
    return `${value}%`;
  }
  return agentChangeDisplayValue(value);
}

function durationText(ms: number): string {
  if (ms >= 3_600_000 && ms % 3_600_000 === 0) {
    return `${ms / 3_600_000} h`;
  }
  if (ms >= 60_000) {
    return `${Math.round(ms / 60_000)} min`;
  }
  if (ms >= 1_000) {
    return `${Math.round(ms / 1_000)} s`;
  }
  return `${ms} ms`;
}

function levelText(value: unknown): string {
  if (value === 'read' || value === 'edit') {
    return value;
  }
  return 'none';
}

function exposureText(value: unknown): string {
  if (value === 'direct') {
    return 'Direct';
  }
  if (value === 'deferred') {
    return 'Deferred';
  }
  if (value === null || value === undefined) {
    return 'Default';
  }
  return agentChangeDisplayValue(value);
}
