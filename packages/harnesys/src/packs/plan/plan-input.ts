import type { JsonSchema } from '../../domain/json-schema.ts';
import {
  PLAN_ITEM_STATUSES,
  type PlanItemStatus,
  SUBAGENT_ROLES,
  type SubagentRole,
} from '../../domain/plan.ts';
export const PLAN_ACTIONS = ['save', 'get', 'delete', 'item_update'] as const;
export type PlanAction = (typeof PLAN_ACTIONS)[number];
export interface PlanBodyItem {
  id?: string;
  title: string;
  description: string;
  subagentRole?: SubagentRole;
}
// Kept as suggested role hints for the schema description, never as a hard enum.
export interface PlanItemUpdateEntry {
  itemId: string;
  status?: PlanItemStatus;
  resultNote?: string;
}
export interface PlanToolInput {
  action?: unknown;
  overview?: unknown;
  items?: unknown;
  itemId?: unknown;
  status?: unknown;
  resultNote?: unknown;
}
export interface PlanBodyInput {
  overview: string;
  items: PlanBodyItem[];
}
const PLAN_ITEM_UPDATE_PROPERTIES = {
  itemId: {
    type: 'string',
    description:
      'Plan item id, unique id prefix (8+ chars), or order number from plan with action "get"; bare — no id: prefix, quotes or trailing punctuation.',
  },
  status: {
    type: 'string',
    enum: [...PLAN_ITEM_STATUSES],
    description:
      'New status of the plan item. Required for item_update unless resultNote is provided alone to update the note while keeping the current status.',
  },
  resultNote: {
    type: 'string',
    description:
      'Brief note on what was accomplished or why it failed; omitted keeps the previous note.',
  },
};
const PLAN_ITEM_PROPERTIES = {
  id: {
    type: 'string',
    description:
      'save: optional existing item id from plan action "get". Matching items keep their id, status and resultNote during replan; omit id to add a new pending item.',
  },
  title: { type: 'string', description: 'save: concise actionable title of the task' },
  description: {
    type: 'string',
    description: 'save: detailed technical requirements, files to touch, and verification criteria',
  },
  subagentRole: {
    type: 'string',
    description: `save: optional free-form executor label — a role hint (for example ${SUBAGENT_ROLES.join(', ')}) or the exact name of a subagent/agent that should handle the task.`,
  },
  ...PLAN_ITEM_UPDATE_PROPERTIES,
};
export const PLAN_INPUT_SCHEMA = {
  type: 'object',
  properties: {
    action: {
      type: 'string',
      enum: [...PLAN_ACTIONS],
      description:
        'save = create or overwrite the plan (needs overview and items); get = read the current plan and item statuses; delete = delete the plan; item_update = update item statuses (needs itemId/status or items batch).',
    },
    overview: {
      type: 'string',
      description: 'save only. Architecture overview and main goal of this plan.',
    },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: PLAN_ITEM_PROPERTIES,
      },
      description:
        'save: ordered tasks [{id?, title, description, subagentRole?}] (at least one); pass id from plan get to keep an existing item status/resultNote on replan. item_update: batch form [{itemId, status?, resultNote?}] applied in order and written once; status is required unless resultNote alone updates the note; reports {updated, failed, planStatus}, and a failed entry keeps its old status.',
    },
    itemId: {
      ...PLAN_ITEM_UPDATE_PROPERTIES.itemId,
      description: `item_update single form. ${PLAN_ITEM_UPDATE_PROPERTIES.itemId.description}`,
    },
    status: {
      ...PLAN_ITEM_UPDATE_PROPERTIES.status,
      description: 'item_update single form. New status of the plan item.',
    },
    resultNote: {
      ...PLAN_ITEM_UPDATE_PROPERTIES.resultNote,
      description: `item_update. ${PLAN_ITEM_UPDATE_PROPERTIES.resultNote.description}`,
    },
  },
  required: ['action'],
} as JsonSchema;
export function actionOf(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  return (raw as { action?: unknown }).action;
}
export function hasAction(value: unknown): value is PlanAction {
  return typeof value === 'string' && (PLAN_ACTIONS as readonly unknown[]).includes(value);
}
export function invalidActionError(action: unknown): string {
  const shown = JSON.stringify(action) ?? String(action);
  return `unknown action: ${shown}; valid actions: ${PLAN_ACTIONS.join(', ')}. Use action "save" with overview and items to write the plan, "get" to read it, "delete" to remove it, or "item_update" with itemId/status or an items batch to update task statuses.`;
}
export function planSideEffect(input: unknown): 'read' | 'write' {
  return actionOf(input) === 'get' ? 'read' : 'write';
}
function planBodyItem(raw: unknown, index: number): PlanBodyItem {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error(
      `plan action "save" items[${index}] must be an object with title and description`,
    );
  }
  const entry = raw as Record<string, unknown>;
  if (typeof entry.title !== 'string' || typeof entry.description !== 'string') {
    throw new Error(
      `plan action "save" items[${index}] requires title and description (strings); call plan with action "save" and the ordered task list.`,
    );
  }
  if (entry.id !== undefined && (typeof entry.id !== 'string' || entry.id.trim() === '')) {
    throw new Error(
      `plan action "save" items[${index}].id must be a non-empty string from plan action "get" when updating an existing item.`,
    );
  }
  let subagentRole: SubagentRole | undefined;
  if (entry.subagentRole !== undefined) {
    if (typeof entry.subagentRole !== 'string' || entry.subagentRole.trim() === '') {
      throw new Error(
        `plan action "save" items[${index}].subagentRole must be a non-empty string (a role hint or an agent/subagent name).`,
      );
    }
    subagentRole = entry.subagentRole.trim();
  }
  return {
    ...(entry.id !== undefined ? { id: entry.id.trim() } : {}),
    title: entry.title,
    description: entry.description,
    ...(subagentRole === undefined ? {} : { subagentRole }),
  };
}
export function planBodyInput(input: PlanToolInput): PlanBodyInput {
  if (typeof input.overview !== 'string') {
    throw new Error(
      'plan action "save" requires overview (string); call plan with action "save" and overview + items.',
    );
  }
  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new Error(
      'plan action "save" requires items (a non-empty array of {title, description, subagentRole?}); call plan with action "save" and overview + items.',
    );
  }
  return {
    overview: input.overview,
    items: input.items.map((item, index) => planBodyItem(item, index)),
  };
}
export function itemUpdateEntries(items: unknown): readonly unknown[] {
  if (!Array.isArray(items)) {
    throw new Error(
      'plan action "item_update" requires items to be an array of {itemId, status, resultNote?} entries',
    );
  }
  return items;
}
