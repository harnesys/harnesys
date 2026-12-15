import type { AgentChangeDiff } from 'harnesys';
import {
  agentChangeDisplayValue,
  agentChangeFields,
  agentChangeListDelta,
  agentChangeRecordChanges,
  agentChangeWorkspaceText,
} from './agent-change/fields.ts';
import {
  agentChangeBudgetChanges,
  agentChangeExposureChanges,
  agentChangeModeChanges,
  agentChangePluginChanges,
  agentChangeSourceLevelChanges,
} from './agent-change/formatters.ts';
import type { AgentChangeField } from './agent-change/types.ts';
import { threadEventText } from './event-prompt.ts';

export type AgentChangeWakeOutcome = 'approved' | 'denied' | 'expired';

export interface AgentChangeSummaryLine {
  label: string;
  value: string;
}

const MAX_VALUE_CHARS = 240;
const MAX_LIST_ITEMS = 12;

export function agentChangeSummaryLines(diff: AgentChangeDiff): AgentChangeSummaryLine[] {
  return agentChangeFields(diff).map((field) => ({
    label: field.label,
    value: truncate(summaryValueOf(field)),
  }));
}

function summaryValueOf(field: AgentChangeField): string {
  switch (field.kind) {
    case 'tools':
    case 'list':
    case 'sources':
      return listSummary(field.before, field.after);
    case 'modes':
      return modeSummary(field.before, field.after);
    case 'permissions':
      return (
        agentChangeRecordChanges(field.before, field.after)
          .map((entry) => `${entry.key}: ${compact(entry.before)} → ${compact(entry.after)}`)
          .join(' · ') || 'unchanged'
      );
    case 'budget':
      return (
        agentChangeBudgetChanges(field.before, field.after)
          .map((change) => `${change.label}: ${change.before} → ${change.after}`)
          .join(' · ') || 'unchanged'
      );
    case 'source-levels':
      return (
        agentChangeSourceLevelChanges(field.before, field.after)
          .map((change) => `${change.source}: ${change.before} → ${change.after}`)
          .join(' · ') || 'unchanged'
      );
    case 'plugins':
      return (
        agentChangePluginChanges(field.before, field.after)
          .map(
            (change) =>
              `${change.name}: ${change.before ? 'on' : 'off'} → ${change.after ? 'on' : 'off'}`,
          )
          .join(' · ') || 'unchanged'
      );
    case 'exposure':
      return (
        agentChangeExposureChanges(field.before, field.after)
          .map((change) => `${change.tool}: ${change.before} → ${change.after}`)
          .join(' · ') || 'unchanged'
      );
    case 'mode':
      return `${compact(field.before)} → ${compact(field.after)}`;
    case 'workspace':
      return `${agentChangeWorkspaceText(field.before)} → ${agentChangeWorkspaceText(field.after)}`;
    default:
      return `${compact(field.before)} → ${compact(field.after)}`;
  }
}

function listSummary(before: unknown, after: unknown): string {
  const delta = agentChangeListDelta(before, after);
  const parts: string[] = [];
  if (delta.added.length > 0) {
    parts.push(`+${joinItems(delta.added)}`);
  }
  if (delta.removed.length > 0) {
    parts.push(`−${joinItems(delta.removed)}`);
  }
  return parts.join(' · ') || 'unchanged';
}

function modeSummary(before: unknown, after: unknown): string {
  const changes = agentChangeModeChanges(before, after);
  if (changes === null) {
    return `${agentChangeDisplayValue(before)} → ${agentChangeDisplayValue(after)}`;
  }
  const added = changes.filter((change) => change.kind === 'added').map((change) => change.name);
  const removed = changes
    .filter((change) => change.kind === 'removed')
    .map((change) => change.name);
  const changed = changes
    .filter((change) => change.kind === 'changed')
    .map((change) => change.name);
  const parts: string[] = [];
  if (added.length > 0) {
    parts.push(`+${joinItems(added)}`);
  }
  if (removed.length > 0) {
    parts.push(`−${joinItems(removed)}`);
  }
  if (changed.length > 0) {
    parts.push(`changed ${joinItems(changed)}`);
  }
  return parts.join(' · ') || 'unchanged';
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
