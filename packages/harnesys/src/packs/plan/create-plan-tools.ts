import { MIN_PREFIX_LEN } from '../../constants.ts';
import type { JsonSchema } from '../../domain/json-schema.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import { PLAN_ITEM_STATUSES, type PlanItemStatus, type SubagentRole } from '../../domain/plan.ts';
import type { PlanItem, PlanItemUpdateInput, PlanPort, PlanSnapshot } from '../../ports/plan.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { runBatch } from '../issues/batch.ts';
export interface CreatePlanToolsParams {
  plan: PlanPort;
  resolveScope: () => CapabilityScope;
}
interface PlanBodyItem {
  title: string;
  description: string;
  subagentRole?: SubagentRole;
}
interface PlanItemUpdateEntry {
  itemId: string;
  status: PlanItemStatus;
  resultNote?: string;
}
interface PlanItemUpdateToolInput extends Partial<PlanItemUpdateEntry> {
  items?: PlanItemUpdateEntry[];
}
interface PlanBodyInput {
  overview: string;
  items: PlanBodyItem[];
}
const PLAN_ITEM_UPDATE_PROPERTIES = {
  itemId: {
    type: 'string',
    description: 'Plan item id, unique id prefix, or order number from plan_get.',
  },
  status: {
    type: 'string',
    enum: [...PLAN_ITEM_STATUSES],
    description: 'New status of the plan item',
  },
  resultNote: {
    type: 'string',
    description:
      'Brief note or summary of what was accomplished or why it failed; omitted keeps the previous note.',
  },
};
const PLAN_BODY_INPUT = {
  type: 'object',
  properties: {
    overview: {
      type: 'string',
      description: 'Architecture overview and main goal of this plan',
    },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Concise actionable title of the task' },
          description: {
            type: 'string',
            description:
              'Detailed technical requirements, files to touch, and verification criteria',
          },
          subagentRole: {
            type: 'string',
            enum: ['explore', 'coder', 'verifier', 'general'],
            description:
              'Optional recommended subagent role: explore, coder, verifier, or general.',
          },
        },
        required: ['title', 'description'],
      },
      minItems: 1,
      description: 'List of ordered tasks to accomplish the objective',
    },
  },
  required: ['overview', 'items'],
} as JsonSchema;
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
      error: `Plan item id is required. Valid ids: ${validPlanIds(items)}. Use id, unique id prefix, or order from plan_get.`,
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
    error: `Plan item "${query}" not found. Valid ids: ${validPlanIds(items)}. Use id, unique id prefix, or order from plan_get.`,
  };
}
function resolvePlanItemUpdate(items: PlanItem[], entry: PlanItemUpdateEntry): PlanItemUpdateInput {
  if (!(PLAN_ITEM_STATUSES as readonly string[]).includes(String(entry.status))) {
    throw new Error(
      `Unknown plan item status "${String(entry.status)}". Valid statuses: ${PLAN_ITEM_STATUSES.join(', ')}.`,
    );
  }
  const resolved = resolvePlanItemId(items, String(entry.itemId ?? ''));
  if ('error' in resolved) {
    throw new Error(resolved.error);
  }
  return {
    itemId: resolved.id,
    status: entry.status,
    ...(entry.resultNote !== undefined ? { resultNote: entry.resultNote } : {}),
  };
}
export function createPlanTools(deps: CreatePlanToolsParams): ToolDefinition[] {
  const loadPlan = async (scope: CapabilityScope): Promise<PlanSnapshot> => {
    const plan = await deps.plan.get(scope);
    if (!plan) {
      throw new Error('No active plan found for this thread. Call plan_get to verify.');
    }
    return plan;
  };
  const updateOne = async (scope: CapabilityScope, entry: PlanItemUpdateEntry) => {
    const plan = await loadPlan(scope);
    const update = resolvePlanItemUpdate(plan.items, entry);
    const result = await deps.plan.updateItems(scope, { planId: plan.id, updates: [update] });
    const item = result.items.find((i) => i.id === update.itemId);
    return {
      ok: true,
      itemId: item?.id ?? update.itemId,
      status: item?.status ?? update.status,
      planStatus: result.status,
    };
  };
  const updateMany = async (scope: CapabilityScope, entries: PlanItemUpdateEntry[]) => {
    const plan = await loadPlan(scope);
    const outcome = await runBatch(
      entries,
      'items',
      async (entry) => resolvePlanItemUpdate(plan.items, entry),
      (entry, error) => ({ itemId: entry.itemId, error }),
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
  };
  return [
    tool('plan_save', {
      group: 'plan',
      description:
        'Create or overwrite the execution plan for this thread. One plan per thread: saving again replaces it. Write the plan before starting multi-step work, then track progress with plan_item_update. Call plan_save alone and wait for its result before calling plan_item_update: parallel calls in one batch read a stale plan. Plan-level status is derived from item states: draft while all items are pending, completed when all are completed or cancelled, in_progress otherwise.',
      input: PLAN_BODY_INPUT,
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as PlanBodyInput;
          const plan = await deps.plan.save(scope, {
            overview: input.overview,
            items: input.items,
          });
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
        }),
    }),
    tool('plan_item_update', {
      group: 'plan',
      description:
        'Update task statuses in the thread plan: one itemId/status or an items batch applied in a single plan write. Prefer one batched call over one call per item. Accepts the id, a unique id prefix (8+ chars), or the order number from plan_get. Pass the bare id without id: prefix, quotes, or trailing punctuation. Always update status as you progress! The returned planStatus is derived from item states: draft while all items are pending, completed when all are completed or cancelled, in_progress otherwise.',
      input: {
        type: 'object',
        properties: {
          ...PLAN_ITEM_UPDATE_PROPERTIES,
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: PLAN_ITEM_UPDATE_PROPERTIES,
              required: ['itemId', 'status'],
            },
            description:
              'Batch form: several {itemId, status, resultNote} updates in one call, applied in order and written once. Reports {updated, failed, planStatus}; a failed entry keeps its old status.',
          },
        },
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as PlanItemUpdateToolInput;
          if (input.items !== undefined) {
            if (input.itemId !== undefined || input.status !== undefined) {
              throw new Error('Provide either itemId/status or items, not both');
            }
            return updateMany(scope, input.items);
          }
          if (input.itemId === undefined || input.status === undefined) {
            throw new Error('Provide itemId and status, or an items array');
          }
          return updateOne(scope, {
            itemId: input.itemId,
            status: input.status,
            resultNote: input.resultNote,
          });
        }),
    }),
    tool('plan_delete', {
      group: 'plan',
      description:
        'Delete the execution plan for this thread and clear it from the Inspector. Use when the goal is abandoned. When the goal continues with changes, prefer plan_save as the replan path.',
      input: { type: 'object' },
      execute: async () =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const result = await deps.plan.delete(scope);
          return {
            ok: true,
            deleted: result.deleted,
            message: result.deleted ? 'Plan deleted.' : 'No active plan found for this thread.',
          };
        }),
    }),
    tool('plan_get', {
      group: 'plan',
      description:
        'Get current execution plan and tasks status for this thread. The plan-level status is derived from item states: draft while all items are pending, completed when all are completed or cancelled, in_progress otherwise.',
      input: { type: 'object' },
      execute: async () =>
        runGuard(async () => {
          const scope = deps.resolveScope();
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
        }),
    }),
  ];
}
