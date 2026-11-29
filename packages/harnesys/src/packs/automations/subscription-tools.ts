import type { CapabilityScope } from '../../domain/pack.ts';
import type { AutomationAdminPort } from '../../ports/automation-admin.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { runGuard } from '../issues/run-guard.ts';

export interface SubscriptionToolsDeps {
  automations: AutomationAdminPort;
  resolveScope: () => CapabilityScope;
}

interface FiresInput {
  instanceId?: string;
  limit?: number;
}

export function createSubscriptionTools(deps: SubscriptionToolsDeps): ToolDefinition[] {
  return [
    tool('automation_events', {
      group: 'automations',
      description:
        'Event catalog for platform subscriptions — the menu automation_create subscribes to. Every entry: name (namespace:domain:event, e.g. platform:issues:changed) and source ("platform" or { addonId, available }); title and description appear only on add-on entries, platform entries carry neither; source.available false means the add-on that declares the event is disabled, so a subscription pattern hitting only those events never fires. Patterns are globs over the full event name: * matches anywhere in the name, including across ":" segments — platform:*, platform:issues:*, acme.github:pulls:*, *:*:failed. List here before creating or editing a subscription.',
      input: { type: 'object' },
      execute: () =>
        runGuard(async () => ({ items: await deps.automations.events(deps.resolveScope().orgId) })),
    }),
    tool('automation_fires', {
      group: 'automations',
      description:
        'Fire journal of trigger instances (kept for 7 days): newest-first entries { instanceId, runKey, outcome, reason, runId, firedAt }. Outcomes: fired (an agent run started), queued (the thread was busy, the wake is queued), script-only (scripts ran, no agent), suppressed (blocked before the run; reason says why: limits, no_target, a pre-script verdict), failed (dispatch error). Pass instanceId to see one instance, limit defaults to 20.',
      input: {
        type: 'object',
        properties: {
          instanceId: { type: 'string', minLength: 1 },
          limit: { type: 'integer', minimum: 1, maximum: 100 },
        },
        additionalProperties: false,
      },
      execute: (raw) =>
        runGuard(async () => {
          const input = raw as FiresInput;
          return {
            items: await deps.automations.fires(deps.resolveScope().orgId, {
              ...(input.instanceId === undefined ? {} : { instanceId: input.instanceId }),
              limit: input.limit ?? 20,
            }),
          };
        }),
    }),
  ];
}
