import type { EventCatalogEntry, TriggerFireLogEntry } from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { AutomationAdminPort } from '../../ports/automation-admin.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { runGuard } from '../issues/run-guard.ts';

export interface LogToolsDeps {
  automations: AutomationAdminPort;
  resolveScope: () => CapabilityScope;
}

const LOG_ACTIONS = ['events', 'fires', 'script_runs'] as const;
type LogAction = (typeof LOG_ACTIONS)[number];

export interface LogsInput {
  action?: unknown;
  name?: string;
  instanceId?: string;
  limit?: number;
  outcome?: string;
  since?: string;
}

const FIRE_OUTCOMES = [
  'fired',
  'queued',
  'notified',
  'script-only',
  'script-running',
  'suppressed',
  'failed',
] as const;

const ACTION_FIELDS: Record<LogAction, readonly string[]> = {
  events: ['name'],
  fires: ['instanceId', 'limit', 'outcome', 'since'],
  script_runs: ['instanceId', 'limit'],
};

function hasLogAction(value: unknown): value is LogAction {
  return typeof value === 'string' && (LOG_ACTIONS as readonly unknown[]).includes(value);
}

function invalidLogActionError(action: unknown): string {
  const shown = JSON.stringify(action) ?? String(action);
  return `unknown action: ${shown}; valid actions: ${LOG_ACTIONS.join(', ')}. Use action "events" for the subscription event catalog, "fires" for the 7-day fire journal, or "script_runs" for pre/post script runs.`;
}

function rejectFieldsForAction(input: LogsInput, action: LogAction): void {
  const allowed = new Set<string>(ACTION_FIELDS[action]);
  const rejected = Object.keys(input).filter((key) => key !== 'action' && !allowed.has(key));
  if (rejected.length > 0) {
    throw new Error(
      `automation action "${action}" does not accept ${rejected.join(', ')}; valid fields for "${action}": ${['action', ...allowed].join(', ')}`,
    );
  }
}

interface FiresQuery {
  instanceId?: string;
  limit: number;
  outcome?: string;
  sinceMs?: number;
}

function firesQueryOf(input: LogsInput): FiresQuery | { error: string } {
  const sinceMs = input.since === undefined ? undefined : Date.parse(input.since);
  if (sinceMs !== undefined && Number.isNaN(sinceMs)) {
    return { error: 'since must be an ISO-8601 timestamp, e.g. 2026-12-07T00:00:00Z' };
  }
  return {
    limit: input.limit ?? 20,
    ...(input.instanceId === undefined ? {} : { instanceId: input.instanceId }),
    ...(input.outcome === undefined ? {} : { outcome: input.outcome }),
    ...(sinceMs === undefined ? {} : { sinceMs }),
  };
}

function withoutPayload(entry: EventCatalogEntry): EventCatalogEntry {
  const compact: EventCatalogEntry = { ...entry };
  delete compact.payload;
  return compact;
}

async function eventsOf(
  deps: LogToolsDeps,
  input: LogsInput,
): Promise<{ items: EventCatalogEntry[] }> {
  const entries = await deps.automations.events(deps.resolveScope().orgId);
  if (input.name === undefined) {
    return { items: entries.map(withoutPayload) };
  }
  return { items: entries.filter((entry) => entry.name === input.name) };
}

async function firesOf(
  deps: LogToolsDeps,
  input: LogsInput,
): Promise<{ items: TriggerFireLogEntry[] } | { error: string }> {
  const query = firesQueryOf(input);
  if ('error' in query) {
    return query;
  }
  return { items: await deps.automations.fires(deps.resolveScope().orgId, query) };
}

async function scriptRunsOf(deps: LogToolsDeps, input: LogsInput): Promise<unknown> {
  if (input.instanceId === undefined) {
    throw new Error(
      'automation action "script_runs" requires instanceId (a trigger instance from automation action "list")',
    );
  }
  return await deps.automations.scriptRuns(
    deps.resolveScope().orgId,
    input.instanceId,
    input.limit ?? 20,
  );
}

async function executeLogs(deps: LogToolsDeps, raw: unknown): Promise<unknown> {
  const input = (raw ?? {}) as LogsInput;
  if (!hasLogAction(input.action)) {
    throw new Error(invalidLogActionError(input.action));
  }
  rejectFieldsForAction(input, input.action);
  if (input.action === 'events') {
    return await eventsOf(deps, input);
  }
  if (input.action === 'fires') {
    return await firesOf(deps, input);
  }
  return await scriptRunsOf(deps, input);
}

export function createAutomationLogTool(deps: LogToolsDeps): ToolDefinition {
  return tool('automation_logs', {
    group: 'automations',
    sideEffect: 'read',
    description:
      'Read automation logs by action. action "events": event catalog for platform subscriptions (the menu automation action "create" subscribes to; list it before creating or editing one). Entries: { name (namespace:domain:event, e.g. platform:issues:changed), source ("platform" | { addonId, available }), title?, description? (only when declared) }. Pass name to return only that entry, including its payload: the JSON Schema of the event payload; subscription filters are dot-paths into that payload (e.g. issue.statusKey, change). source.available=false: the declaring add-on is disabled, so a pattern matching only such events never fires. Patterns are globs over the full name; * matches anywhere, including across ":" segments: platform:*, platform:issues:*, acme.github:pulls:*, *:*:failed. ' +
      'action "fires": fire journal of trigger instances (kept for 7 days): newest-first entries { instanceId, runKey, outcome, reason, runId, title, summary, firedAt }. title is the trigger event headline (for example an email subject) when it differs from the instance label; summary is a short human-readable preview of the event fields and text. Outcomes: fired (an agent run started), queued (the thread was busy, the wake is queued), notified (delivered to a notification channel), script-only (the script job finished, no agent), script-running (the fire started a detached script job and returned; it settles to fired/script-only/failed, with the result from action "script_runs"), suppressed (blocked before the run; reason says why: limits, no_target, a pre-script verdict), failed (dispatch error or a crashed script job). Pass instanceId to see one instance, limit defaults to 20; outcome and since (ISO timestamp) narrow the journal when debugging one failure. ' +
      'action "script_runs": recent pre/post script runs of one instance (instanceId required): stage, status (running while a detached scripts-only job is alive, then the final HookRunStatus), exit code, duration, cwd, gate verdict, summary and output tails (flushed while a job runs); limit defaults to 20, max 100. Use it to debug why a gate suppressed a fire or how a detached job ended.',
    input: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [...LOG_ACTIONS],
          description:
            'events = event catalog for platform subscriptions (optional name); fires = per-fire journal kept 7 days (optional instanceId, outcome, since; limit defaults 20); script_runs = recent pre/post script runs of one instance (instanceId required; limit defaults 20).',
        },
        name: {
          type: 'string',
          minLength: 1,
          description: 'events: return only this event, including its payload schema.',
        },
        instanceId: {
          type: 'string',
          minLength: 1,
          description:
            'fires: narrow the journal to one instance; script_runs: the instance to inspect (required).',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 100,
          description: 'fires/script_runs: max rows per page, 1..100. Default 20.',
        },
        outcome: {
          type: 'string',
          enum: [...FIRE_OUTCOMES],
          description: 'fires: only fires with this outcome.',
        },
        since: {
          type: 'string',
          minLength: 1,
          description:
            'fires: only fires at or after this ISO-8601 timestamp (the journal keeps 7 days).',
        },
      },
      required: ['action'],
      additionalProperties: false,
    },
    execute: (raw) => runGuard(async () => await executeLogs(deps, raw)),
  });
}
