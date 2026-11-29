import type { FieldValue, TriggerInstanceView, WorkspaceRef } from '@harnesys/contracts';
import { WorkspaceRefSchema } from '@harnesys/contracts';
import type { Agent } from '@/entities/agent';
import type { NotificationChannelView } from '@/shared/api/notifications';
import type {
  SubscriptionConfigBody,
  SubscriptionTargetBody,
  SubscriptionUpsertBody,
} from '@/shared/api/subscriptions';
import { SUBSCRIPTION_TRIGGER_ID } from '@/shared/api/subscriptions';
import { buildValidator, type FieldErrors } from '@/shared/descriptor-forms';
import { parseCommaList, serializeCommaList } from '@/shared/descriptor-forms/model/comma-list';

export type SubscriptionFilterKind = 'equals' | 'list' | 'glob';

export interface SubscriptionFilterRow {
  path: string;
  kind: SubscriptionFilterKind;
  /** Raw editor text; `list` rows are comma-separated values. */
  value: string;
}

export type SubscriptionTargetKind = 'thread' | 'notify';

export interface SubscriptionDraft {
  label: string;
  events: string[];
  filterRows: SubscriptionFilterRow[];
  rawFilters: string;
  useRawFilters: boolean;
  targetKind: SubscriptionTargetKind;
  agentId: string;
  threadId: string;
  workspace: WorkspaceRef | null;
  channel: string;
  recipient: Record<string, FieldValue>;
  enabled: boolean;
}

export interface SubscriptionBodyResult {
  body: SubscriptionUpsertBody | null;
  error: string | null;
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

export function buildFiltersJson(draft: SubscriptionDraft): FiltersBuildResult {
  if (draft.useRawFilters) {
    const trimmed = draft.rawFilters.trim();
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
  for (const row of draft.filterRows) {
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
export function subscriptionRowsError(draft: SubscriptionDraft): string | null {
  const hasPath = draft.filterRows.some((row) => row.path.trim() !== '');
  const globMissing = draft.filterRows.some(
    (row) => row.kind === 'glob' && row.path.trim() !== '' && row.value.trim() === '',
  );
  if (hasPath && globMissing) {
    return 'Glob filters need a pattern value.';
  }
  return null;
}

export interface SubscriptionInstanceInfo {
  events: string[];
  filterRows: SubscriptionFilterRow[];
  rawFilters: string;
  useRawFilters: boolean;
  targetKind: 'thread' | 'notify';
  threadId: string;
  agentId: string;
  workspace: WorkspaceRef | null;
  channel: string;
  recipient: Record<string, FieldValue>;
}

export function subscriptionInfoOf(instance: TriggerInstanceView): SubscriptionInstanceInfo {
  const config = instance.config as Record<string, unknown>;
  const events = typeof config.events === 'string' ? parseCommaList(config.events) : [];
  const filtersText = typeof config.filters === 'string' ? config.filters : '';
  const rows = parseFilterRows(filtersText);
  const target =
    instance.target !== null &&
    typeof instance.target === 'object' &&
    !Array.isArray(instance.target)
      ? (instance.target as Record<string, unknown>)
      : {};
  const recipient: Record<string, FieldValue> = {};
  if (
    target.recipient !== null &&
    typeof target.recipient === 'object' &&
    !Array.isArray(target.recipient)
  ) {
    for (const [key, value] of Object.entries(target.recipient as Record<string, unknown>)) {
      recipient[key] = typeof value === 'object' ? JSON.stringify(value) : String(value ?? '');
    }
  }
  const workspace = WorkspaceRefSchema.safeParse(target.workspace);
  return {
    events,
    filterRows: rows ?? [],
    rawFilters: rows === null ? filtersText : filtersText.trim(),
    useRawFilters: rows === null,
    targetKind: target.kind === 'notify' ? 'notify' : 'thread',
    threadId: typeof target.threadId === 'string' ? target.threadId : '',
    agentId: typeof target.agentId === 'string' ? target.agentId : '',
    workspace: workspace.success ? workspace.data : null,
    channel: typeof target.channel === 'string' ? target.channel : 'inbox',
    recipient,
  };
}

export function subscriptionConfigOf(draft: SubscriptionDraft): SubscriptionConfigBody | null {
  const filters = buildFiltersJson(draft);
  if (filters.error !== null) {
    return null;
  }
  return {
    events: serializeCommaList(draft.events),
    ...(filters.json === null ? {} : { filters: filters.json }),
  };
}

export function subscriptionTargetOf(
  draft: SubscriptionDraft,
  threadId: string,
): SubscriptionTargetBody {
  if (draft.targetKind === 'notify') {
    const recipient: Record<string, string> = {};
    for (const [key, value] of Object.entries(draft.recipient)) {
      const text = typeof value === 'string' ? value : String(value ?? '');
      if (text !== '') {
        recipient[key] = text;
      }
    }
    return { kind: 'notify', channel: draft.channel, recipient };
  }
  return {
    kind: 'thread',
    threadId,
    agentId: draft.agentId,
    ...(draft.workspace === null ? {} : { workspace: draft.workspace }),
  };
}

export function subscriptionBodyOf(
  draft: SubscriptionDraft,
  threadId: string,
): SubscriptionBodyResult {
  const config = subscriptionConfigOf(draft);
  if (config === null) {
    return { body: null, error: 'Fix the filters before saving.' };
  }
  return {
    body: {
      triggerId: SUBSCRIPTION_TRIGGER_ID,
      label: draft.label.trim(),
      config,
      target: subscriptionTargetOf(draft, threadId),
      enabled: draft.enabled,
    },
    error: null,
  };
}

export function subscriptionEventsSummary(instance: TriggerInstanceView): string {
  const config = instance.config as Record<string, unknown>;
  return typeof config.events === 'string' && config.events.trim() !== '' ? config.events : '—';
}

export function emptySubscriptionDraft(agents: Agent[]): SubscriptionDraft {
  return {
    label: '',
    events: [],
    filterRows: [],
    rawFilters: '',
    useRawFilters: false,
    targetKind: 'thread',
    agentId: agents[0]?.id ?? '',
    threadId: '',
    workspace: null,
    channel: 'inbox',
    recipient: {},
    enabled: true,
  };
}

export function draftFromInstance(
  instance: TriggerInstanceView,
  agents: Agent[],
): SubscriptionDraft {
  const info = subscriptionInfoOf(instance);
  return {
    label: instance.label,
    events: info.events,
    filterRows: info.filterRows,
    rawFilters: info.rawFilters,
    useRawFilters: info.useRawFilters,
    targetKind: info.targetKind,
    agentId: info.agentId || agents[0]?.id || '',
    threadId: info.threadId,
    workspace: info.workspace,
    channel: info.channel,
    recipient: info.recipient,
    enabled: instance.status !== 'paused',
  };
}

export interface SubscriptionNotifyReadiness {
  channel: NotificationChannelView | undefined;
  recipientErrors: FieldErrors;
  missingConnection: boolean;
  ready: boolean;
}

/** Single owner of notify-target readiness: channel picked, connected, recipients valid. */
export function subscriptionNotifyReadiness(
  draft: SubscriptionDraft,
  channels: readonly NotificationChannelView[],
): SubscriptionNotifyReadiness {
  const channel = channels.find((entry) => entry.kind === draft.channel);
  const recipientErrors = buildValidator(channel?.configFields ?? [])(draft.recipient, {});
  const missingConnection =
    channel?.connection.required === true && channel.connection.connected === false;
  const ready =
    draft.channel.length > 0 && !missingConnection && Object.keys(recipientErrors).length === 0;
  return { channel, recipientErrors, missingConnection, ready };
}
