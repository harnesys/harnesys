import { MIN_PREFIX_LEN } from '../../constants.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import { PLAN_ITEM_STATUSES, type PlanItemStatus } from '../../domain/plan.ts';
import type { PlanItem, PlanItemUpdateInput, PlanPort, PlanSnapshot } from '../../ports/plan.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { runBatch } from '../issues/batch.ts';
import {
  hasAction,
  invalidActionError,
  itemUpdateEntries,
  PLAN_INPUT_SCHEMA,
  type PlanItemUpdateEntry,
  type PlanToolInput,
  planBodyInput,
  planSideEffect,
} from './plan-input.ts';

export { PLAN_ACTIONS } from './plan-input.ts';
export interface CreatePlanToolsParams {
  plan: PlanPort;
  resolveScope: () => CapabilityScope;
}
async function runGuard<T>(fn: () => Promise<T>): Promise<
  | T
  | {
      error: string;
    }
> {
  try {
    return await fn();
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}
function validPlanIds(items: PlanItem[]): string {
  const shown = items.slice(0, 10).map((i) => `${i.order}:${i.id} "${i.title}"`);
  const rest = items.length - shown.length;
  return rest > 0 ? `${shown.join(', ')}, and ${rest} more` : shown.join(', ');
}
function normalizePlanItemQuery(raw: string): string {
  let query = raw.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  query = query.replace(/^(id|item)\s*[:=]\s*/i, '');
  query = query.replace(/^[<("'`«»„“‘[]+/, '').replace(/[\])}>"'`«»„“‘.,;:!?]+$/, '');
  return query.trim();
}
function resolvePlanItemId(
  items: PlanItem[],
  rawQuery: string,
):
  | {
      id: string;
    }
  | {
      error: string;
    } {
  const query = normalizePlanItemQuery(rawQuery);
  if (!query) {
    return {
      error: `Plan item id is required. Valid ids: ${validPlanIds(items)}. Use id, unique id prefix, or order from plan with action "get".`,
    };
  }
  const exact = items.find((i) => i.id.toLowerCase() === query.toLowerCase());
  if (exact) {
    return { id: exact.id };
  }
  if (/^\d+$/.test(query)) {
    const byOrder = items.find((i) => i.order === Number(query));
    if (byOrder) {
      return { id: byOrder.id };
    }
  }
  if (query.length >= MIN_PREFIX_LEN) {
    const folded = query.toLowerCase();
    const prefixed = items.filter((i) => i.id.toLowerCase().startsWith(folded));
    if (prefixed.length === 1 && prefixed[0]) {
      return { id: prefixed[0].id };
    }
    if (prefixed.length > 1) {
      return {
        error: `Ambiguous plan item "${query}": matches ${validPlanIds(prefixed)}. Use the full id or order.`,
      };
    }
  }
  return {
    error: `Plan item "${query}" not found. Valid ids: ${validPlanIds(items)}. Use id, unique id prefix, or order from plan with action "get".`,
  };
}
function resolvePlanItemUpdate(items: PlanItem[], rawEntry: unknown): PlanItemUpdateInput {
  const entry =
    typeof rawEntry === 'object' && rawEntry !== null && !Array.isArray(rawEntry)
      ? (rawEntry as Partial<PlanItemUpdateEntry>)
      : {};
  if (entry.resultNote !== undefined && typeof entry.resultNote !== 'string') {
    throw new Error('plan item_update resultNote must be a string when provided.');
  }
  if (entry.status === undefined && entry.resultNote === undefined) {
    throw new Error(
      `Plan item status is required: pass status (${PLAN_ITEM_STATUSES.join(', ')}) or resultNote alone to update only the note for the current status.`,
    );
  }
  if (
    entry.status !== undefined &&
    !(PLAN_ITEM_STATUSES as readonly string[]).includes(String(entry.status))
  ) {
    throw new Error(
      `Unknown plan item status "${String(entry.status)}". Valid statuses: ${PLAN_ITEM_STATUSES.join(', ')}.`,
    );
  }
  const resolved = resolvePlanItemId(items, String(entry.itemId ?? ''));
  if ('error' in resolved) {
    throw new Error(resolved.error);
  }
  const item = items.find((candidate) => candidate.id === resolved.id);
  const status = (entry.status ?? item?.status ?? 'pending') as PlanItemStatus;
  return {
    itemId: resolved.id,
    status,
    ...(entry.resultNote !== undefined ? { resultNote: entry.resultNote } : {}),
  };
}
async function loadPlan(
  deps: CreatePlanToolsParams,
  scope: CapabilityScope,
): Promise<PlanSnapshot> {
  const plan = await deps.plan.get(scope);
  if (!plan) {
    throw new Error('No active plan found for this thread. Call plan with action "get" to verify.');
  }
  return plan;
}
async function updateOne(deps: CreatePlanToolsParams, scope: CapabilityScope, entry: unknown) {
  const plan = await loadPlan(deps, scope);
  const update = resolvePlanItemUpdate(plan.items, entry);
  const result = await deps.plan.updateItems(scope, { planId: plan.id, updates: [update] });
  const item = result.items.find((i) => i.id === update.itemId);
  return {
    ok: true,
    itemId: item?.id ?? update.itemId,
    status: item?.status ?? update.status,
    planStatus: result.status,
  };
}
async function updateMany(
  deps: CreatePlanToolsParams,
  scope: CapabilityScope,
  entries: readonly unknown[],
) {
  const plan = await loadPlan(deps, scope);
  const outcome = await runBatch(
    entries,
    'items',
    async (entry) => resolvePlanItemUpdate(plan.items, entry),
    (entry, error) => ({
      itemId:
        typeof entry === 'object' && entry !== null
          ? (entry as { itemId?: unknown }).itemId
          : undefined,
      error,
    }),
  );
  if (outcome.items.length === 0) {
    return { ok: false, updated: 0, failed: outcome.failed, planStatus: plan.status };
  }
  const result = await deps.plan.updateItems(scope, { planId: plan.id, updates: outcome.items });
  return {
    ok: true,
    updated: outcome.done,
    failed: outcome.failed,
    planStatus: result.status,
  };
}
async function executeSave(
  deps: CreatePlanToolsParams,
  scope: CapabilityScope,
  input: PlanToolInput,
) {
  const plan = await deps.plan.save(scope, planBodyInput(input));
  return {
    ok: true,
    planId: plan.id,
    totalItems: plan.items.length,
    status: plan.status,
    items: plan.items.map((item) => ({
      id: item.id,
      order: item.order,
      title: item.title,
    })),
    message: `Plan with ${plan.items.length} tasks saved to database and rendered in Inspector.`,
  };
}
async function executeGet(deps: CreatePlanToolsParams, scope: CapabilityScope) {
  const plan = await deps.plan.get(scope);
  if (!plan) {
    return { active: false, plan: null };
  }
  return {
    active: true,
    planId: plan.id,
    status: plan.status,
    overview: plan.overview,
    items: plan.items.map((item) => ({
      id: item.id,
      order: item.order,
      title: item.title,
      description: item.description,
      status: item.status,
      subagentRole: item.subagentRole,
      resultNote: item.resultNote,
    })),
  };
}
async function executeDelete(deps: CreatePlanToolsParams, scope: CapabilityScope) {
  const result = await deps.plan.delete(scope);
  return {
    ok: true,
    deleted: result.deleted,
    message: result.deleted ? 'Plan deleted.' : 'No active plan found for this thread.',
  };
}
async function executeItemUpdate(
  deps: CreatePlanToolsParams,
  scope: CapabilityScope,
  input: PlanToolInput,
) {
  if (input.items !== undefined) {
    if (input.itemId !== undefined || input.status !== undefined) {
      throw new Error('Provide either itemId/status or items, not both');
    }
    return updateMany(deps, scope, itemUpdateEntries(input.items));
  }
  if (input.itemId === undefined) {
    throw new Error(
      'Provide itemId plus status or resultNote, or an items array; call plan action "get" for valid item ids.',
    );
  }
  return updateOne(deps, scope, {
    itemId: input.itemId,
    ...(input.status === undefined ? {} : { status: input.status }),
    ...(input.resultNote === undefined ? {} : { resultNote: input.resultNote }),
  });
}
async function executeAction(deps: CreatePlanToolsParams, input: PlanToolInput): Promise<unknown> {
  const action = input.action;
  if (!hasAction(action)) {
    throw new Error(invalidActionError(action));
  }
  const scope = deps.resolveScope();
  if (action === 'save') {
    return executeSave(deps, scope, input);
  }
  if (action === 'get') {
    return executeGet(deps, scope);
  }
  if (action === 'delete') {
    return executeDelete(deps, scope);
  }
  return executeItemUpdate(deps, scope, input);
}
export function createPlanTools(deps: CreatePlanToolsParams): ToolDefinition[] {
  return [
    tool('plan', {
      group: 'plan',
      description:
        'Manage this thread\'s execution plan by action. action "save": create or overwrite the plan (one plan per thread; saving again replaces it; existing items passed with their id keep status and resultNote, omitted ids add new pending items) with overview and ordered items; optional subagentRole is a free-form role hint or the exact agent/subagent name; write the plan before multi-step work. action "item_update": update task statuses — one itemId/status/resultNote or an items batch applied in a single plan write; status is required unless resultNote alone updates the note; prefer one batched call over one call per item. itemId accepts the id, a unique id prefix (8+ chars), or the order number from action "get"; pass the bare id without id: prefix, quotes or trailing punctuation. Call action "save" alone and wait for its result before action "item_update": parallel calls in one batch read a stale plan. action "get": read the current plan and item statuses. action "delete": delete the plan and clear it from the Inspector; use when the goal is abandoned, and prefer action "save" as the replan path when the goal continues with changes. Plan status derives from item states: draft while all items are pending, completed when all are completed or cancelled, failed when all items are settled and at least one failed, in_progress otherwise.',
      input: PLAN_INPUT_SCHEMA,
      sideEffect: 'write',
      sideEffectFor: planSideEffect,
      execute: async (raw) =>
        runGuard(async () => {
          const input: PlanToolInput =
            typeof raw === 'object' && raw !== null && !Array.isArray(raw)
              ? (raw as PlanToolInput)
              : {};
          return executeAction(deps, input);
        }),
    }),
  ];
}
