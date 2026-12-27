import { StatusCategorySchema } from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  BoardStatusInput,
  IssueTrackerPort,
  StatusCategory,
} from '../../ports/issue-tracker.ts';
import { type SideEffect, type ToolDefinition, tool } from '../../ports/tools.ts';
import { runGuard } from './run-guard.ts';

export interface CreateBoardStatusToolsParams {
  issues: IssueTrackerPort;
  resolveScope: () => CapabilityScope;
}

export const BOARD_STATUS_ACTIONS = ['add', 'update', 'remove', 'reorder'] as const;
export type BoardStatusAction = (typeof BOARD_STATUS_ACTIONS)[number];

interface BoardStatusToolInput {
  action?: unknown;
  boardId?: unknown;
  statusKey?: unknown;
  key?: unknown;
  label?: string;
  category?: StatusCategory;
  order?: unknown;
  color?: string;
  isEntry?: boolean;
  maxRunsPerStatus?: number | null;
  maxConcurrentRuns?: number | null;
  confirm?: boolean;
}

const STATUS_CATEGORIES = StatusCategorySchema.options;

const STATUS_KEY_SCHEMA = {
  type: 'string',
  pattern: '^[a-z0-9][a-z0-9_-]{1,38}$',
  description: 'Permanent column key for action "add" (lowercase letters, digits, - and _).',
};

const BOARD_ID_SCHEMA = { type: 'string', description: 'Board id from issue_board_list.' };

function hasAction(value: unknown): value is BoardStatusAction {
  return typeof value === 'string' && (BOARD_STATUS_ACTIONS as readonly unknown[]).includes(value);
}

function invalidActionError(action: unknown): string {
  const shown = JSON.stringify(action) ?? String(action);
  return `unknown action: ${shown}; valid actions: ${BOARD_STATUS_ACTIONS.join(', ')}. Use action "add" to create a column, "update" to edit one, "remove" to delete an empty column, or "reorder" to set the column order.`;
}

function requireFields(action: BoardStatusAction, input: BoardStatusToolInput, fields: string[]) {
  for (const field of fields) {
    const value = input[field as keyof BoardStatusToolInput];
    if (typeof value !== 'string' || (field === 'boardId' && value.trim() === '')) {
      throw new Error(
        `board_status action "${action}" requires ${field} (string); read the board with issue_board_list and retry with a valid ${field}.`,
      );
    }
  }
}

function requireNumericOrder(action: BoardStatusAction, order: unknown): number | undefined {
  if (order === undefined) {
    return undefined;
  }
  if (typeof order !== 'number' || !Number.isInteger(order) || order < 0) {
    throw new Error(
      `board_status action "${action}" requires order to be a non-negative integer position; omit it to append last.`,
    );
  }
  return order;
}

function requireStatusKeysOrder(action: BoardStatusAction, order: unknown): string[] {
  if (
    !Array.isArray(order) ||
    order.length < 2 ||
    !order.every((entry) => typeof entry === 'string')
  ) {
    throw new Error(
      `board_status action "${action}" requires order to be an array of all current status keys (at least two, first to last); read them with issue_board_list.`,
    );
  }
  return order;
}

function statusFields() {
  return {
    label: { type: 'string', description: 'Visible column name.' },
    category: {
      type: 'string',
      enum: [...STATUS_CATEGORIES],
      description:
        'Dispatch behavior on entry: started fires the assigned/rule agent, finished and cancelled stop the active run, backlog does nothing. New columns default to backlog.',
    },
    order: {
      type: ['integer', 'array'],
      minimum: 0,
      items: { type: 'string' },
      minItems: 2,
      description:
        'add/update: position, lower comes first (non-negative integer; add defaults to last). reorder: all current status keys in the new order (string array, at least two, first to last).',
    },
    color: { type: 'string' },
    isEntry: {
      type: 'boolean',
      description:
        'Marks the column new issues land in. Only one entry column exists; setting it clears the previous one.',
    },
    maxRunsPerStatus: {
      oneOf: [{ type: 'integer', minimum: 1 }, { type: 'null' }],
      description:
        'Optional per-column run-cap override. Automatic dispatch into this column is suppressed once it has this many terminal runs (cancelled counts, in-flight does not): the status does not change, blockedReason reads "run cap reached: <n> runs in <status>" and a suppressed fireTrail entry is written. An explicit action (issue_redispatch, explicit issue_assign, a rule redispatch or a move to another status) lifts the cap once; an automatic rule assign never bypasses it. null removes the override and falls back to the board default (board maxRunsPerStatus, default 10). Omitted keeps the current value.',
    },
    maxConcurrentRuns: {
      oneOf: [{ type: 'integer', minimum: 1 }, { type: 'null' }],
      description:
        'Optional per-column concurrency limit: how many card runs in this column may have been admitted at once. A run over the limit is created as waiting with reason "capacity" and starts when a slot frees. null removes the column limit (the board and organization limits still apply); omitted keeps the current value. The effective limit is the lowest of organization, board, column and agent.',
    },
  };
}

function statusPatchOf(action: BoardStatusAction, input: BoardStatusToolInput): BoardStatusInput {
  const order = requireNumericOrder(action, input.order);
  return {
    ...(input.label !== undefined ? { label: input.label } : {}),
    ...(input.category !== undefined ? { category: input.category } : {}),
    ...(order !== undefined ? { order } : {}),
    ...(input.color !== undefined ? { color: input.color } : {}),
    ...(input.isEntry !== undefined ? { isEntry: input.isEntry } : {}),
    ...(input.maxRunsPerStatus !== undefined ? { maxRunsPerStatus: input.maxRunsPerStatus } : {}),
    ...(input.maxConcurrentRuns !== undefined
      ? { maxConcurrentRuns: input.maxConcurrentRuns }
      : {}),
  };
}

async function dispatchBoardStatus(
  deps: CreateBoardStatusToolsParams,
  scope: CapabilityScope,
  action: BoardStatusAction,
  input: BoardStatusToolInput,
): Promise<unknown> {
  const boardId = input.boardId as string;
  if (action === 'remove') {
    requireFields(action, input, ['statusKey']);
    if (!input.confirm) {
      throw new Error('board_status action "remove" requires confirm=true');
    }
    return await deps.issues.removeBoardStatus(scope, boardId, input.statusKey as string);
  }
  if (action === 'reorder') {
    const order = requireStatusKeysOrder(action, input.order);
    return await deps.issues.reorderBoardStatuses(scope, boardId, order);
  }
  if (action === 'add') {
    requireFields(action, input, ['key', 'label']);
    const body: BoardStatusInput = {
      key: input.key as string,
      label: input.label as string,
      ...statusPatchOf(action, input),
    };
    return await deps.issues.addBoardStatus(scope, boardId, body);
  }
  requireFields(action, input, ['statusKey']);
  return await deps.issues.updateBoardStatus(
    scope,
    boardId,
    input.statusKey as string,
    statusPatchOf(action, input),
  );
}

function boardStatusSideEffect(action: unknown): SideEffect {
  return action === 'remove' ? 'destructive' : 'write';
}

export function createBoardStatusTools(deps: CreateBoardStatusToolsParams): ToolDefinition[] {
  return [
    tool('board_status', {
      sideEffect: 'destructive',
      sideEffectFor: (input) =>
        boardStatusSideEffect((input as BoardStatusToolInput | undefined)?.action),
      group: 'issues',
      description:
        'Manage a board column (status) by action. action "add": create a column — key is permanent and unique per board, label is the visible name, category drives dispatch (see below); order defaults to last; isEntry makes it the creation column and clears the previous entry column. action "update": edit a column without renaming its key (statusKey) — label, category, order, color, isEntry, maxRunsPerStatus and maxConcurrentRuns; omitted fields keep their values; the key is immutable, add a new column instead of renaming. action "remove": delete a board column — irreversible, pass confirm=true; a column that still holds issues is refused, move those issues to another column first. action "reorder": set the column order — order must list every current status key exactly once; read them with issue_board_list first. A board keeps at least two columns. Only started columns fire agents on entry. maxRunsPerStatus optionally overrides the board run cap for this column (null = board default); maxConcurrentRuns optionally limits how many card runs this column may have admitted at once (null = no column limit). Returns the updated board.',
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...BOARD_STATUS_ACTIONS],
            description:
              'add = create a column (needs key and label); update = edit a column (needs statusKey); remove = delete an empty column (needs statusKey and confirm=true); reorder = set the column order (needs order as all status keys).',
          },
          boardId: BOARD_ID_SCHEMA,
          statusKey: {
            type: 'string',
            description: 'Current column key from issue_board_list (update and remove).',
          },
          key: STATUS_KEY_SCHEMA,
          ...statusFields(),
          confirm: {
            type: 'boolean',
            description: 'Required for action "remove"; must be true.',
          },
        },
        required: ['action', 'boardId'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = (raw ?? {}) as BoardStatusToolInput;
          const action = input.action;
          if (!hasAction(action)) {
            throw new Error(invalidActionError(action));
          }
          requireFields(action, input, ['boardId']);
          return dispatchBoardStatus(deps, scope, action, input);
        }),
    }),
  ];
}
