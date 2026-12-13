import { StatusCategorySchema } from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  BoardStatusInput,
  IssueTrackerPort,
  StatusCategory,
} from '../../ports/issue-tracker.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { runGuard } from './run-guard.ts';

export interface CreateBoardStatusToolsParams {
  issues: IssueTrackerPort;
  resolveScope: () => CapabilityScope;
}

interface BoardStatusAddInput {
  boardId: string;
  key: string;
  label: string;
  category?: StatusCategory;
  order?: number;
  color?: string;
  isEntry?: boolean;
  maxRunsPerStatus?: number | null;
  maxConcurrentRuns?: number | null;
}

interface BoardStatusUpdateInput {
  boardId: string;
  statusKey: string;
  label?: string;
  category?: StatusCategory;
  order?: number;
  color?: string;
  isEntry?: boolean;
  maxRunsPerStatus?: number | null;
  maxConcurrentRuns?: number | null;
}

interface BoardStatusRemoveInput {
  boardId: string;
  statusKey: string;
  confirm: boolean;
}

interface BoardStatusReorderInput {
  boardId: string;
  order: string[];
}

const STATUS_CATEGORIES = StatusCategorySchema.options;

const STATUS_KEY_SCHEMA = {
  type: 'string',
  pattern: '^[a-z0-9][a-z0-9_-]{1,38}$',
  description: 'Permanent column key (lowercase letters, digits, - and _).',
};

const BOARD_ID_SCHEMA = { type: 'string', description: 'Board id from issue_board_list.' };

function statusFields() {
  return {
    label: { type: 'string', description: 'Visible column name.' },
    category: {
      type: 'string',
      enum: [...STATUS_CATEGORIES],
      description:
        'Dispatch behavior on entry: started fires the assigned/rule agent, finished and cancelled stop the active run, backlog does nothing. New columns default to backlog.',
    },
    order: { type: 'integer', minimum: 0, description: 'Position; lower comes first.' },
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

function boardStatusAddBody(input: BoardStatusAddInput): BoardStatusInput {
  return {
    key: input.key,
    label: input.label,
    ...(input.category !== undefined ? { category: input.category } : {}),
    ...(input.order !== undefined ? { order: input.order } : {}),
    ...(input.color !== undefined ? { color: input.color } : {}),
    ...(input.isEntry !== undefined ? { isEntry: input.isEntry } : {}),
    ...(input.maxRunsPerStatus !== undefined ? { maxRunsPerStatus: input.maxRunsPerStatus } : {}),
    ...(input.maxConcurrentRuns !== undefined
      ? { maxConcurrentRuns: input.maxConcurrentRuns }
      : {}),
  };
}

function boardStatusInput(input: BoardStatusUpdateInput): BoardStatusInput {
  return {
    ...(input.label !== undefined ? { label: input.label } : {}),
    ...(input.category !== undefined ? { category: input.category } : {}),
    ...(input.order !== undefined ? { order: input.order } : {}),
    ...(input.color !== undefined ? { color: input.color } : {}),
    ...(input.isEntry !== undefined ? { isEntry: input.isEntry } : {}),
    ...(input.maxRunsPerStatus !== undefined ? { maxRunsPerStatus: input.maxRunsPerStatus } : {}),
    ...(input.maxConcurrentRuns !== undefined
      ? { maxConcurrentRuns: input.maxConcurrentRuns }
      : {}),
  };
}

export function createBoardStatusTools(deps: CreateBoardStatusToolsParams): ToolDefinition[] {
  return [
    tool('board_status_add', {
      group: 'issues',
      description:
        'Add a column (status) to a board. key is permanent and unique per board; label is the visible name; category drives dispatch (see below); maxRunsPerStatus optionally overrides the board run cap for this column (null = board default); maxConcurrentRuns optionally limits how many card runs this column may have admitted at once (null = no column limit). order defaults to last; isEntry makes it the creation column and clears the previous entry column. A board keeps at least two columns. Returns the updated board.',
      input: {
        type: 'object',
        properties: {
          boardId: BOARD_ID_SCHEMA,
          key: STATUS_KEY_SCHEMA,
          ...statusFields(),
        },
        required: ['boardId', 'key', 'label'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as BoardStatusAddInput;
          return await deps.issues.addBoardStatus(scope, input.boardId, boardStatusAddBody(input));
        }),
    }),
    tool('board_status_update', {
      group: 'issues',
      description:
        'Edit a board column without renaming its key: label, category, order, color, isEntry, maxRunsPerStatus (per-column run-cap override; null falls back to the board default) and maxConcurrentRuns (per-column concurrency limit; null removes it). Omitted fields keep their values; setting isEntry clears the previous entry column. The key is immutable — add a new column instead of renaming. Returns the updated board.',
      input: {
        type: 'object',
        properties: {
          boardId: BOARD_ID_SCHEMA,
          statusKey: { type: 'string', description: 'Current column key from issue_board_list.' },
          ...statusFields(),
        },
        required: ['boardId', 'statusKey'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as BoardStatusUpdateInput;
          return await deps.issues.updateBoardStatus(
            scope,
            input.boardId,
            input.statusKey,
            boardStatusInput(input),
          );
        }),
    }),
    tool('board_status_remove', {
      group: 'issues',
      description:
        'Delete a board column. This is irreversible: pass confirm=true. A column that still holds issues is refused — move those issues to another column first. A board keeps at least two columns. Returns the updated board.',
      input: {
        type: 'object',
        properties: {
          boardId: BOARD_ID_SCHEMA,
          statusKey: { type: 'string', description: 'Column key from issue_board_list.' },
          confirm: { type: 'boolean' },
        },
        required: ['boardId', 'statusKey', 'confirm'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as BoardStatusRemoveInput;
          if (!input.confirm) {
            throw new Error('board_status_remove requires confirm=true');
          }
          return await deps.issues.removeBoardStatus(scope, input.boardId, input.statusKey);
        }),
    }),
    tool('board_status_reorder', {
      group: 'issues',
      description:
        'Set the column order of a board. order must list every current status key exactly once; read them with issue_board_list first. Returns the updated board.',
      input: {
        type: 'object',
        properties: {
          boardId: BOARD_ID_SCHEMA,
          order: {
            type: 'array',
            items: { type: 'string' },
            minItems: 2,
            description: 'All status keys, first to last.',
          },
        },
        required: ['boardId', 'order'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as BoardStatusReorderInput;
          return await deps.issues.reorderBoardStatuses(scope, input.boardId, input.order);
        }),
    }),
  ];
}
