import type { AgentChangeDiff, AgentChangeDiffEntry } from 'harnesys';
import { threadEventText } from './event-prompt.ts';

export type AgentChangeWakeOutcome = 'approved' | 'denied' | 'expired';

export interface AgentChangeSummaryLine {
  label: string;
  value: string;
}

const MAX_VALUE_CHARS = 240;
const MAX_LIST_ITEMS = 12;

const FIELD_LABELS: Record<string, string> = {
  tools: 'Tools',
  exposure: 'Exposure',
  budget: 'Budget',
  skills: 'Skills',
  permissions: 'Permissions',
  modeId: 'Mode',
  modes: 'Modes',
  runMode: 'Thread mode',
  workspace: 'Thread workspace',
  mcpServers: 'MCP servers',
  enabledPlugins: 'Plugins',
  sharedSourceIds: 'Shared sources',
  sourceLevels: 'Source levels',
  secretNames: 'Secrets',
  name: 'Name',
  description: 'Description',
};

const LIST_FIELDS: ReadonlySet<string> = new Set([
  'tools',
  'skills',
  'modes',
  'mcpServers',
  'sharedSourceIds',
  'secretNames',
]);

const MAP_FIELDS: ReadonlySet<string> = new Set(['permissions', 'enabledPlugins', 'sourceLevels']);

export function agentChangeSummaryLines(diff: AgentChangeDiff): AgentChangeSummaryLine[] {
  const lines: AgentChangeSummaryLine[] = [];
  for (const key of Object.keys(diff)) {
    const entry = diff[key];
    if (entry === undefined) {
      continue;
    }
    lines.push({ label: FIELD_LABELS[key] ?? key, value: changeValueOf(key, entry) });
  }
  return lines;
}

function changeValueOf(key: string, entry: AgentChangeDiffEntry): string {
  if (LIST_FIELDS.has(key)) {
    return listChangeOf(entry.before, entry.after);
  }
  if (MAP_FIELDS.has(key)) {
    return mapChangeOf(entry.before, entry.after);
  }
  if (key === 'exposure') {
    return exposureChangeOf(entry.before, entry.after);
  }
  if (key === 'workspace') {
    return workspaceChangeOf(entry.before, entry.after);
  }
  return truncate(`${compact(entry.before)} → ${compact(entry.after)}`);
}

function workspaceChangeOf(before: unknown, after: unknown): string {
  return truncate(`${workspaceValueOf(before)} → ${workspaceValueOf(after)}`);
}

function workspaceValueOf(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return 'unset';
  }
  const record = value as { ref?: unknown; branch?: unknown };
  const label = workspaceRefLabel(record.ref);
  return typeof record.branch === 'string' ? `${label} @ ${record.branch}` : label;
}

function workspaceRefLabel(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return 'thread directory';
  }
  const ref = value as {
    kind?: unknown;
    sourceId?: unknown;
    worktreeId?: unknown;
    path?: unknown;
    subpath?: unknown;
  };
  const subpath = typeof ref.subpath === 'string' ? `/${ref.subpath}` : '';
  if (ref.kind === 'folder' && typeof ref.path === 'string') {
    return `${ref.path}${subpath}`;
  }
  if (ref.kind === 'source' && typeof ref.sourceId === 'string') {
    return `source ${ref.sourceId}${subpath}`;
  }
  if (ref.kind === 'worktree' && typeof ref.worktreeId === 'string') {
    return `worktree ${ref.worktreeId}${subpath}`;
  }
  if (ref.kind === 'thread') {
    return 'thread directory';
  }
  if (ref.kind === 'inherit') {
    return 'agent default';
  }
  return 'thread directory';
}

function listChangeOf(before: unknown, after: unknown): string {
  const beforeList = stringList(before);
  const afterList = stringList(after);
  const added = afterList.filter((item) => !beforeList.includes(item));
  const removed = beforeList.filter((item) => !afterList.includes(item));
  const parts: string[] = [];
  if (added.length > 0) {
    parts.push(`+${joinItems(added)}`);
  }
  if (removed.length > 0) {
    parts.push(`−${joinItems(removed)}`);
  }
  return truncate(parts.join(' · ') || 'unchanged');
}

function mapChangeOf(before: unknown, after: unknown): string {
  const beforeMap = recordOf(before);
  const afterMap = recordOf(after);
  const keys = [...new Set([...Object.keys(beforeMap), ...Object.keys(afterMap)])].sort();
  const changed = keys
    .filter((key) => compact(beforeMap[key]) !== compact(afterMap[key]))
    .map(
      (key) => `${key}: ${compact(beforeMap[key] ?? 'none')} → ${compact(afterMap[key] ?? 'none')}`,
    );
  return truncate(changed.join(' · ') || 'unchanged');
}

function exposureChangeOf(before: unknown, after: unknown): string {
  const beforeExposure = recordOf(before);
  const afterExposure = recordOf(after);
  const parts: string[] = [];
  const defaultMode = compact(afterExposure.default);
  if (beforeExposure.default !== afterExposure.default && defaultMode !== 'none') {
    parts.push(`default: ${defaultMode}`);
  }
  const direct = listChangeOf(beforeExposure.direct, afterExposure.direct);
  if (direct !== 'unchanged') {
    parts.push(`direct ${direct}`);
  }
  const deferred = listChangeOf(beforeExposure.deferred, afterExposure.deferred);
  if (deferred !== 'unchanged') {
    parts.push(`deferred ${deferred}`);
  }
  return truncate(parts.join(' · ') || 'unchanged');
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

function recordOf(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function joinItems(items: readonly string[]): string {
  const shown = items.slice(0, MAX_LIST_ITEMS);
  const suffix = items.length > shown.length ? ` +${items.length - shown.length} more` : '';
  return `${shown.join(', ')}${suffix}`;
}

function compact(value: unknown): string {
  if (value === null || value === undefined) {
    return 'none';
  }
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

function truncate(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length <= MAX_VALUE_CHARS) {
    return trimmed;
  }
  return `${trimmed.slice(0, MAX_VALUE_CHARS - 1)}…`;
}

export interface AgentChangeWakeInput {
  outcome: AgentChangeWakeOutcome;
  changeId: string;
  requestedBy: string;
  reason: string;
  diff: AgentChangeDiff;
  note?: string;
  at?: string;
}

function isThreadModeDiff(diff: AgentChangeDiff): boolean {
  const keys = Object.keys(diff);
  return keys.length === 1 && keys[0] === 'runMode';
}

function isThreadWorkspaceDiff(diff: AgentChangeDiff): boolean {
  const keys = Object.keys(diff);
  return keys.length === 1 && keys[0] === 'workspace';
}

export function agentChangeWakeText(input: AgentChangeWakeInput): string {
  const threadMode = isThreadModeDiff(input.diff);
  const threadWorkspace = isThreadWorkspaceDiff(input.diff);
  return threadEventText({
    kind: 'approval',
    source: 'agent_change',
    code: input.changeId,
    status: input.outcome,
    badge: input.requestedBy,
    ...(input.at === undefined ? {} : { at: input.at }),
    title: wakeTitle(input.outcome, threadMode, threadWorkspace),
    fields: [
      ...agentChangeSummaryLines(input.diff),
      ...(input.note === undefined
        ? []
        : [
            {
              label: input.outcome === 'denied' ? 'Deny reason' : 'Decision note',
              value: input.note,
            },
          ]),
    ],
    body: input.reason,
    instructions: wakeInstructions(input.outcome, threadMode, threadWorkspace),
  });
}

function wakeTitle(
  outcome: AgentChangeWakeOutcome,
  threadMode: boolean,
  threadWorkspace: boolean,
): string {
  if (threadMode) {
    return THREAD_MODE_TITLES[outcome];
  }
  return threadWorkspace ? THREAD_WORKSPACE_TITLES[outcome] : TITLES[outcome];
}

function wakeInstructions(
  outcome: AgentChangeWakeOutcome,
  threadMode: boolean,
  threadWorkspace: boolean,
): string {
  if (threadMode) {
    return THREAD_MODE_INSTRUCTIONS[outcome];
  }
  return threadWorkspace ? THREAD_WORKSPACE_INSTRUCTIONS[outcome] : INSTRUCTIONS[outcome];
}

const TITLES: Record<AgentChangeWakeOutcome, string> = {
  approved: 'Capability change approved',
  denied: 'Capability change denied',
  expired: 'Capability change expired',
};

const THREAD_MODE_TITLES: Record<AgentChangeWakeOutcome, string> = {
  approved: 'Thread mode approved',
  denied: 'Thread mode denied',
  expired: 'Thread mode expired',
};

const THREAD_WORKSPACE_TITLES: Record<AgentChangeWakeOutcome, string> = {
  approved: 'Thread workspace approved',
  denied: 'Thread workspace denied',
  expired: 'Thread workspace expired',
};

const INSTRUCTIONS: Record<AgentChangeWakeOutcome, string> = {
  approved:
    'The change is applied and in effect from this run. Continue the task you were working on; do not repeat work that is already done.',
  denied:
    'The owner denied the change, so nothing was applied. Continue without those capabilities and do not repeat the same request unless the owner asks for it.',
  expired:
    'The change expired without a decision, so nothing was applied. Continue without those capabilities; ask the owner before requesting it again.',
};

const THREAD_MODE_INSTRUCTIONS: Record<AgentChangeWakeOutcome, string> = {
  approved:
    'The thread now runs the new mode. Continue the task you were working on; do not repeat work that is already done.',
  denied:
    'The owner denied the mode switch, so the thread keeps its current mode. Continue without the other mode and do not repeat the request unless the owner asks for it.',
  expired:
    'The mode switch expired without a decision, so the thread keeps its current mode. Continue without it; ask the owner before requesting it again.',
};

const THREAD_WORKSPACE_INSTRUCTIONS: Record<AgentChangeWakeOutcome, string> = {
  approved:
    'The thread now runs in the new location. This run starts there; continue the task you were working on and do not repeat work that is already done.',
  denied:
    'The owner denied the workspace switch, so the thread keeps its current location. Continue there and do not repeat the request unless the owner asks for it.',
  expired:
    'The workspace switch expired without a decision, so the thread keeps its current location. Continue there; ask the owner before requesting it again.',
};
