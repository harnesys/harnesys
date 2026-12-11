import type { CapabilityScope } from '../../domain/pack.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { runGuard } from '../issues/run-guard.ts';
import { type AutomationCreateToolInput, createPayloadOf } from './automation-target.ts';
import { deliveryOf, readbackOf } from './delivery.ts';
import { type AutomationToolsDeps, CREATE_INPUT_SCHEMA, TARGET_AGENT_RULE } from './schemas.ts';
import { withWorkspaceView } from './workspace.ts';

interface CreateResult {
  ok: true;
  instance: unknown;
  delivery: ReturnType<typeof deliveryOf>;
  readback: ReturnType<typeof readbackOf>;
  deduplicated?: true;
  createdThread?: { threadId?: string; agentId?: string; title: string };
}

async function createResultOf(
  deps: AutomationToolsDeps,
  instance: Parameters<typeof deliveryOf>[0],
  scope: CapabilityScope,
  input: AutomationCreateToolInput,
): Promise<CreateResult> {
  const mapped = await withWorkspaceView(deps, scope, instance);
  const delivery = deliveryOf(mapped, scope);
  return {
    ok: true,
    instance: mapped,
    delivery,
    readback: readbackOf(mapped),
    ...(mapped.deduplicated === true ? { deduplicated: true as const } : {}),
    ...(input.targetKind === 'new'
      ? {
          createdThread: {
            threadId: delivery.threadId,
            agentId: delivery.agentId,
            title: input.label,
          },
        }
      : {}),
  };
}

interface CreateManyInput {
  items: AutomationCreateToolInput[];
}

export function createAutomationCreateTools(deps: AutomationToolsDeps): ToolDefinition[] {
  return [
    tool('automation_create', {
      group: 'automations',
      description:
        'Create a trigger instance. Pick targetKind first: "current" = this chat and you, "new" = a dedicated chat thread created for agentId, "existing" = a threadId you already know, "notify" = a notification with no agent run. ' +
        'Trigger source: addonId+kind of an installed add-on (config fields: automation_kind_list), or omit both for a platform event subscription (kind "subscription"): config { events, filters? }, events = comma-separated globs over automation_events names, e.g. "platform:issues:*, acme.github:pulls:*", filters = optional JSON string of dot-path matchers: equality "{\\"change\\":\\"status\\"}", a list, or a glob "{\\"changedPath\\":{\\"glob\\":\\"runs/*/manifest.json\\"}}". It fires when a catalog event matches a pattern (and the filters): a thread target wakes the thread with the event payload; a notify target delivers a notification with outcome "notified" and runs no agent — scripts are not allowed there. ' +
        TARGET_AGENT_RULE +
        ' Set once=true for a one-shot instance: after the first accepted fire it archives itself instead of firing again. A thread can hold several instances; all must share one workspace (or all leave it unset), else the host rejects the create with 422. Fires serialize through the thread queue: a fire while the thread is busy is queued and delivered later. workspace and scripts are validated by the host; non-empty scripts are acknowledged automatically.',
      input: CREATE_INPUT_SCHEMA,
      execute: (raw) =>
        runGuard(async () => {
          const input = raw as AutomationCreateToolInput;
          const scope = deps.resolveScope();
          const instance = await deps.automations.create(
            scope.orgId,
            await createPayloadOf(deps, input, scope),
          );
          return await createResultOf(deps, instance, scope, input);
        }),
    }),
    tool('automation_create_many', {
      group: 'automations',
      description:
        'Create several trigger instances in one call (1-20 items, each with the automation_create input including targetKind). Items are created independently: a rejected item returns ok:false and does not roll back the others. Returns { created, deduplicated, items }: each item is { ok: true, instance, delivery, readback, deduplicated?, createdThread? } or { ok: false, label, error }. Give every item a clientKey when the batch may be retried.',
      input: {
        type: 'object',
        properties: {
          items: {
            type: 'array',
            minItems: 1,
            maxItems: 20,
            items: CREATE_INPUT_SCHEMA,
          },
        },
        required: ['items'],
        additionalProperties: false,
      },
      execute: (raw) =>
        runGuard(async () => {
          const input = raw as CreateManyInput;
          const scope = deps.resolveScope();
          const items: Array<CreateResult | { ok: false; label: string; error: string }> = [];
          let created = 0;
          let deduplicated = 0;
          for (const item of input.items) {
            try {
              const instance = await deps.automations.create(
                scope.orgId,
                await createPayloadOf(deps, item, scope),
              );
              if (instance.deduplicated === true) {
                deduplicated += 1;
              } else {
                created += 1;
              }
              items.push(await createResultOf(deps, instance, scope, item));
            } catch (error) {
              items.push({
                ok: false,
                label: item.label,
                error: error instanceof Error ? error.message : String(error),
              });
            }
          }
          return { created, deduplicated, items };
        }),
    }),
  ];
}
