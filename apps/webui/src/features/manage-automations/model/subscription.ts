import {
  automationTargetKindOf,
  type FieldValue,
  NotificationTargetSchema,
  PLATFORM_TRIGGER_OWNER,
  type TriggerInstanceView,
} from '@harnesys/contracts';
import type { ClientAutomation } from '@/entities/automation';
import type { NotificationChannelView } from '@/shared/api/notifications';
import { buildValidator, type FieldErrors } from '@/shared/descriptor-forms';
import { parseCommaList } from '@/shared/descriptor-forms/model/comma-list';
import { targetOf } from '../ui/addon-trigger-draft';

export type SubscriptionFilterKind = 'equals' | 'list' | 'glob';

export interface SubscriptionFilterRow {
  path: string;
  kind: SubscriptionFilterKind;
  /** Raw editor text; `list` rows are comma-separated values. */
  value: string;
}

export interface SubscriptionFiltersState {
  filterRows: SubscriptionFilterRow[];
  rawFilters: string;
  useRawFilters: boolean;
}

/** Parses a filter JSON string; `{}`-shaped matchers only, else `null`. */
export function parseFilterRows(json: string): SubscriptionFilterRow[] | null {
  const trimmed = json.trim();
  if (trimmed === '') {
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  const rows: SubscriptionFilterRow[] = [];
  for (const [path, matcher] of Object.entries(parsed as Record<string, unknown>)) {
    if (
      typeof matcher === 'string' ||
      typeof matcher === 'number' ||
      typeof matcher === 'boolean'
    ) {
      rows.push({ path, kind: 'equals', value: String(matcher) });
      continue;
    }
    if (
      Array.isArray(matcher) &&
      matcher.every(
        (item) => typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean',
      )
    ) {
      rows.push({ path, kind: 'list', value: matcher.map((item) => String(item)).join(', ') });
      continue;
    }
    if (
      matcher !== null &&
      typeof matcher === 'object' &&
      !Array.isArray(matcher) &&
      typeof (matcher as Record<string, unknown>).glob === 'string' &&
      Object.keys(matcher).length === 1
    ) {
      rows.push({ path, kind: 'glob', value: String((matcher as Record<string, unknown>).glob) });
      continue;
    }
    return null;
  }
  return rows;
}

/** Coerces a scalar token to its JSON form when it parses as a non-object value. */
function scalarToken(text: string): string | number | boolean {
  const trimmed = text.trim();
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (parsed === null || typeof parsed === 'object') {
      return trimmed;
    }
    return parsed as string | number | boolean;
  } catch {
    return trimmed;
  }
}

export interface FiltersBuildResult {
  json: string | null;
  error: string | null;
}

export function buildFiltersJson(state: SubscriptionFiltersState): FiltersBuildResult {
  if (state.useRawFilters) {
    const trimmed = state.rawFilters.trim();
    if (trimmed === '') {
      return { json: null, error: null };
    }
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { json: null, error: 'Filters JSON must be an object of path matchers.' };
      }
    } catch {
      return { json: null, error: 'Filters JSON is invalid.' };
    }
    return { json: trimmed, error: null };
  }
  const matchers: Record<string, unknown> = {};
  for (const row of state.filterRows) {
    const path = row.path.trim();
    if (path === '') {
      continue;
    }
    if (row.kind === 'glob') {
      matchers[path] = { glob: row.value.trim() };
      continue;
    }
    const tokens = parseCommaList(row.value);
    if (tokens.length === 0) {
      matchers[path] = row.value.trim();
      continue;
    }
    const scalars = tokens.map((token) => scalarToken(token));
    matchers[path] = row.kind === 'list' || scalars.length > 1 ? scalars : scalars[0];
  }
  const entries = Object.keys(matchers).length;
  if (entries === 0) {
    return { json: null, error: null };
  }
  return { json: JSON.stringify(matchers), error: null };
}

/** Errors when rows carry paths but produce no usable matcher object. */
export function subscriptionRowsError(state: SubscriptionFiltersState): string | null {
  const globMissing = state.filterRows.some(
    (row) => row.kind === 'glob' && row.path.trim() !== '' && row.value.trim() === '',
  );
  if (globMissing) {
    return 'Glob filters need a pattern value.';
  }
  return null;
}

export function subscriptionEventsSummary(instance: TriggerInstanceView): string {
  const config = instance.config as Record<string, unknown>;
  return typeof config.events === 'string' && config.events.trim() !== '' ? config.events : '—';
}

/** Rows/raw editor state seeded from the stored filters JSON string. */
export function filtersStateOf(filters: string): SubscriptionFiltersState {
  const rows = parseFilterRows(filters);
  return rows === null
    ? { filterRows: [], rawFilters: filters, useRawFilters: true }
    : { filterRows: rows, rawFilters: filters, useRawFilters: false };
}

export interface SubscriptionTargetState {
  channel: string;
  recipient: Record<string, FieldValue>;
}

export const INBOX_CHANNEL = 'inbox';

export type InboxRecipientKind =
  | 'org-notice'
  | 'actor'
  | 'department-lead'
  | 'department-members'
  | 'org-role';

export interface SubscriptionNotifyReadiness {
  channel: NotificationChannelView | undefined;
  recipientErrors: FieldErrors;
  inboxError: string | null;
  missingConnection: boolean;
  ready: boolean;
}

function plainRecipient(recipient: Record<string, FieldValue>): Record<string, string> | null {
  const plain: Record<string, string> = {};
  for (const [key, value] of Object.entries(recipient)) {
    if (value === undefined || value === null) {
      continue;
    }
    if (typeof value === 'string') {
      plain[key] = value;
      continue;
    }
    if (typeof value === 'number' || typeof value === 'boolean') {
      plain[key] = String(value);
      continue;
    }
    return null;
  }
  return plain;
}

/** The inbox accepts org notice, actor, unit or org-role targets; the contract owns the shapes. */
export function inboxRecipientError(recipient: Record<string, FieldValue>): string | null {
  const plain = plainRecipient(recipient);
  if (plain === null) {
    return 'Inbox recipients use actorId, departmentId + targetKind, or targetKind + role.';
  }
  return NotificationTargetSchema.safeParse(plain).success
    ? null
    : 'Pick an inbox recipient: the whole org, one teammate, a unit lead or members, or an org role.';
}

export function inboxRecipientKindOf(
  recipient: Record<string, FieldValue>,
): InboxRecipientKind | null {
  const plain = plainRecipient(recipient);
  if (plain === null) {
    return null;
  }
  if (Object.keys(plain).length === 0) {
    return 'org-notice';
  }
  if (typeof plain.actorId === 'string') {
    return 'actor';
  }
  if (plain.targetKind === 'department-lead' || plain.targetKind === 'department-members') {
    return plain.targetKind;
  }
  if (plain.targetKind === 'org-role') {
    return 'org-role';
  }
  return null;
}

/** Single owner of notify-target readiness: channel picked, connected, recipients valid. */
export function subscriptionNotifyReadiness(
  target: SubscriptionTargetState,
  channels: readonly NotificationChannelView[],
): SubscriptionNotifyReadiness {
  const channel = channels.find((entry) => entry.kind === target.channel);
  const recipientErrors = buildValidator(channel?.configFields ?? [])(target.recipient, {});
  const missingConnection =
    channel?.connection.required === true && channel.connection.connected === false;
  const inboxError =
    target.channel === INBOX_CHANNEL ? inboxRecipientError(target.recipient) : null;
  const ready =
    target.channel.length > 0 &&
    !missingConnection &&
    inboxError === null &&
    Object.keys(recipientErrors).length === 0;
  return { channel, recipientErrors, inboxError, missingConnection, ready };
}

/** Desk-automation view of a platform subscription instance for the shared trigger dialog. */
export function subscriptionAutomationOf(
  instance: TriggerInstanceView,
  orgId: string,
): ClientAutomation {
  const target = targetOf(instance.target);
  return {
    id: instance.instanceId,
    projectId: orgId,
    integrationId: PLATFORM_TRIGGER_OWNER,
    kind: instance.triggerId,
    source: 'addon',
    label: instance.label,
    description: '',
    status: instance.status === 'paused' ? 'paused' : 'active',
    running: false,
    threadId: target.threadId ?? null,
    targetAgentId: target.agentId ?? null,
    targetKind: automationTargetKindOf(target.kind),
    channel: target.channel ?? null,
    connection: { required: false, connected: true },
    meta: {},
    availableAt: null,
    archivedAt: instance.archivedAt,
    updatedAt: instance.updatedAt,
  };
}
