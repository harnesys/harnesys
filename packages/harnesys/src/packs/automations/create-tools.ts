import { validateToolInput } from '../../application/tool-registry.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { runGuard } from '../issues/run-guard.ts';
import { type AutomationCreateToolInput, createPayloadOf } from './automation-target.ts';
import { deliveryOf, readbackOf } from './delivery.ts';
import {
  type AutomationToolsDeps,
  CREATE_INPUT_SCHEMA,
  CREATE_TOOL_INPUT_SCHEMA,
  TARGET_AGENT_RULE,
} from './schemas.ts';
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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const ALLOWED_CREATE_FIELDS = new Set(Object.keys(CREATE_INPUT_SCHEMA.properties ?? {}));

function validateCreateInput(value: unknown, path: string): AutomationCreateToolInput {
  if (isPlainObject(value)) {
    const unknown = Object.keys(value).filter((key) => !ALLOWED_CREATE_FIELDS.has(key));
    if (unknown.length > 0) {
      throw new Error(
        `automation action "create" ${path} has unknown field(s): ${unknown.join(', ')}; allowed fields: ${[...ALLOWED_CREATE_FIELDS].join(', ')} — remove them and retry`,
      );
    }
  }
  const validation = validateToolInput(CREATE_INPUT_SCHEMA, value);
  if (!validation.ok) {
    throw new Error(
      `automation action "create" ${path} is invalid: ${validation.errors}; pass valid fields and retry (required: label, targetKind)`,
    );
  }
  return value as AutomationCreateToolInput;
}

function batchItemsOf(raw: Record<string, unknown>): AutomationCreateToolInput[] | undefined {
  if (raw.items === undefined) {
    return undefined;
  }
  const extra = Object.keys(raw).filter((key) => key !== 'items');
  if (extra.length > 0) {
    throw new Error(
      `automation action "create" cannot mix items with top-level create fields (${extra.join(', ')}); pass either one create input or items: [...]`,
    );
  }
  const validation = validateToolInput(CREATE_TOOL_INPUT_SCHEMA, raw);
  if (!validation.ok) {
    throw new Error(`automation action "create" items is invalid: ${validation.errors}`);
  }
  const items = raw.items as unknown[];
  return items.map((item, index) => validateCreateInput(item, `items[${index}]`));
}

async function createBatch(
  deps: AutomationToolsDeps,
  items: AutomationCreateToolInput[],
): Promise<{
  created: number;
  deduplicated: number;
  items: Array<CreateResult | { ok: false; label: string; error: string }>;
}> {
  const scope = deps.resolveScope();
  const results: Array<CreateResult | { ok: false; label: string; error: string }> = [];
  let created = 0;
  let deduplicated = 0;
  for (const item of items) {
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
      results.push(await createResultOf(deps, instance, scope, item));
    } catch (error) {
      results.push({
        ok: false,
        label: item.label,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { created, deduplicated, items: results };
}

export function createAutomationCreateTools(deps: AutomationToolsDeps): ToolDefinition[] {
  return [
    tool('automation_create', {
      group: 'automations',
      sideEffect: 'write',
      description:
        'Create a trigger instance, or a batch with items: [...] (1-20 create inputs, each with the same fields as the single form). Single form takes the create fields at top level (label and targetKind required); batch items are created independently: a rejected item returns ok:false and does not roll back the others. Do not mix items with top-level create fields. ' +
        'Before choosing addonId/kind call automation action "kind_list" even when the request already names a schedule: installed add-ons may declare event kinds ("Fires when …") that fit reactions better than cron; scheduler.cron is for sweeps, digests and deadlines, and notify targets cost no tokens. ' +
        'Pick targetKind first: "current" = this chat and you, "new" = a dedicated chat thread created for agentId (titled with the label), "existing" = a known threadId whose members include agentId, "script" = scripts only, "notify" = channel+recipient with no agent run, "workflow" = start a workflow run with workflowId, optional workflowVersion and args (no agent or thread). ' +
        'Source: addonId+kind of an installed add-on (config fields from automation action "kind_list"), or omit both for a platform event subscription: config { events, filters? } where events is comma-separated globs over automation action "events" names and filters is an optional JSON string of dot-path matchers (equality, list or glob). A thread target wakes the thread with the event payload; notify journals "notified" and rejects scripts; workflow journals "fired" with the workflow runId. ' +
        TARGET_AGENT_RULE +
        ' once=true makes the instance one-shot (self-archives after the first accepted fire); a thread can hold several instances only with the same workspace; fires serialize through the thread queue. workspace and scripts are validated; non-empty scripts are acknowledged automatically. Single result: { ok: true, instance, delivery, readback, deduplicated?, createdThread? }; batch result: { created, deduplicated, items } where each item is that single result or { ok: false, label, error }. Give every batch item a clientKey when the batch may be retried. Target rules, filters, scripts and delivery details: load the automations skill.',
      input: CREATE_TOOL_INPUT_SCHEMA,
      execute: (raw) =>
        runGuard(async () => {
          if (!isPlainObject(raw)) {
            throw new Error(
              'automation action "create" input must be an object: pass one create input at top level or items: [...] for a batch',
            );
          }
          const items = batchItemsOf(raw);
          if (items !== undefined) {
            return await createBatch(deps, items);
          }
          const input = validateCreateInput(raw, 'input');
          const scope = deps.resolveScope();
          const instance = await deps.automations.create(
            scope.orgId,
            await createPayloadOf(deps, input, scope),
          );
          return await createResultOf(deps, instance, scope, input);
        }),
    }),
  ];
}
