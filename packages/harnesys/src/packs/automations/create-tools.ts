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
        'Create a trigger instance. Pick targetKind first: "current" = this chat and you, "new" = a dedicated chat thread created for agentId (titled with the label), "existing" = a known threadId whose members include agentId, "script" = scripts only, "notify" = channel+recipient with no agent run, "workflow" = start a workflow run with workflowId, optional workflowVersion and args (no agent or thread). ' +
        'Source: addonId+kind of an installed add-on (config fields from automation_kind_list), or omit both for a platform event subscription: config { events, filters? } where events is comma-separated globs over automation_events names and filters is an optional JSON string of dot-path matchers (equality, list or glob). A thread target wakes the thread with the event payload; notify journals "notified" and rejects scripts; workflow journals "fired" with the workflow runId. ' +
        TARGET_AGENT_RULE +
        ' once=true makes the instance one-shot (self-archives after the first accepted fire); a thread can hold several instances only with the same workspace; fires serialize through the thread queue. workspace and scripts are validated; non-empty scripts are acknowledged automatically. Target rules, filters, scripts and delivery details: load the automations skill.',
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
