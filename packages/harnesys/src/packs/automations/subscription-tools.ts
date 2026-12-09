import type { EventCatalogEntry } from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { AutomationAdminPort } from '../../ports/automation-admin.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { runGuard } from '../issues/run-guard.ts';

export interface SubscriptionToolsDeps {
  automations: AutomationAdminPort;
  resolveScope: () => CapabilityScope;
}

interface EventsInput {
  name?: string;
}

interface FiresInput {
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

export function createSubscriptionTools(deps: SubscriptionToolsDeps): ToolDefinition[] {
  return [
    tool('automation_events', {
      group: 'automations',
      description:
        'Event catalog for platform subscriptions (the menu automation_create subscribes to; list it before creating or editing one). Entries: { name (namespace:domain:event, e.g. platform:issues:changed), source ("platform" | { addonId, available }), title?, description? (only when declared) }. Pass name to return only that entry, including its payload: the JSON Schema of the event payload; subscription filters are dot-paths into that payload (e.g. issue.statusKey, change). source.available=false: the declaring add-on is disabled, so a pattern matching only such events never fires. Patterns are globs over the full name; * matches anywhere, including across ":" segments: platform:*, platform:issues:*, acme.github:pulls:*, *:*:failed.',
      input: {
        type: 'object',
        properties: {
          name: {
            type: 'string',
            minLength: 1,
            description: 'Return only this event, including its payload schema.',
          },
        },
        additionalProperties: false,
      },
      execute: (raw) =>
        runGuard(async () => {
          const input = (raw ?? {}) as EventsInput;
          const entries = await deps.automations.events(deps.resolveScope().orgId);
          if (input.name === undefined) {
            return { items: entries.map(withoutPayload) };
          }
          return { items: entries.filter((entry) => entry.name === input.name) };
        }),
    }),
    tool('automation_fires', {
      group: 'automations',
      description:
        'Fire journal of trigger instances (kept for 7 days): newest-first entries { instanceId, runKey, outcome, reason, runId, firedAt }. Outcomes: fired (an agent run started), queued (the thread was busy, the wake is queued), notified (delivered to a notification channel), script-only (the script job finished, no agent), script-running (the fire started a detached script job and returned; it settles to fired/script-only/failed, with the result in automation_script_runs), suppressed (blocked before the run; reason says why: limits, no_target, a pre-script verdict), failed (dispatch error or a crashed script job). Pass instanceId to see one instance, limit defaults to 20; outcome and since (ISO timestamp) narrow the journal when debugging one failure.',
      input: {
        type: 'object',
        properties: {
          instanceId: { type: 'string', minLength: 1 },
          limit: { type: 'integer', minimum: 1, maximum: 100 },
          outcome: {
            type: 'string',
            enum: [...FIRE_OUTCOMES],
            description: 'Only fires with this outcome',
          },
          since: {
            type: 'string',
            minLength: 1,
            description:
              'Only fires at or after this ISO-8601 timestamp (the journal keeps 7 days)',
          },
        },
        additionalProperties: false,
      },
      execute: (raw) =>
        runGuard(async () => {
          const query = firesQueryOf(raw as FiresInput);
          if ('error' in query) {
            return query;
          }
          return {
            items: await deps.automations.fires(deps.resolveScope().orgId, query),
          };
        }),
    }),
  ];
}

interface FiresQuery {
  instanceId?: string;
  limit: number;
  outcome?: string;
  sinceMs?: number;
}

function firesQueryOf(input: FiresInput): FiresQuery | { error: string } {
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
