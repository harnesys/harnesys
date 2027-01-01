import { ENTITY_COLOR_NAMES } from '@harnesys/contracts';
import {
  buildBudgetedPage,
  limitError,
  offsetBeyondError,
  toolOutputBudget,
} from '../../application/tools/budgeted-page.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { IssueBoardRecord, IssueTrackerPort } from '../../ports/issue-tracker.ts';
import { type SideEffect, type ToolContext, type ToolDefinition, tool } from '../../ports/tools.ts';
import { runBatch } from './batch.ts';
import { createBoardStatusTools } from './create-board-status-tools.ts';
import { createBoardTools } from './create-board-tools.ts';
import { createIssueRuleTools } from './create-issue-rule-tools.ts';
import { runGuard } from './run-guard.ts';
export interface CreateIssueMetaToolsParams {
  issues: IssueTrackerPort;
  resolveScope: () => CapabilityScope;
}
export const LABEL_ACTIONS = ['list', 'create', 'delete'] as const;
export type LabelAction = (typeof LABEL_ACTIONS)[number];
interface LabelCreateEntry {
  title: string;
  color?: string;
}
interface LabelToolInput extends Partial<LabelCreateEntry> {
  action?: unknown;
  labels?: LabelCreateEntry[];
  labelId?: string;
  labelIds?: string[];
  confirm?: boolean;
}
function hasLabelAction(value: unknown): value is LabelAction {
  return typeof value === 'string' && (LABEL_ACTIONS as readonly unknown[]).includes(value);
}
function invalidLabelActionError(action: unknown): string {
  const shown = JSON.stringify(action) ?? String(action);
  return `unknown action: ${shown}; valid actions: ${LABEL_ACTIONS.join(', ')}. Use action "list" to read labels, "create" to add a label or a labels batch, or "delete" to remove labels (confirm=true).`;
}
function labelSideEffectForInput(input: unknown): SideEffect {
  const action = (input as LabelToolInput | undefined)?.action;
  if (action === 'list') {
    return 'read';
  }
  if (action === 'delete') {
    return 'destructive';
  }
  return 'write';
}
async function createLabels(
  deps: CreateIssueMetaToolsParams,
  scope: CapabilityScope,
  input: LabelToolInput,
): Promise<unknown> {
  if (input.labels !== undefined) {
    if (input.title !== undefined) {
      throw new Error('Provide either title or labels, not both');
    }
    const outcome = await runBatch(
      input.labels,
      'labels',
      (entry) => deps.issues.createLabel(scope, { title: entry.title, color: entry.color }),
      (entry, error) => ({ title: entry.title, error }),
    );
    return { created: outcome.done, labels: outcome.items, failed: outcome.failed };
  }
  if (input.title === undefined) {
    throw new Error('Provide title or a labels array');
  }
  return await deps.issues.createLabel(scope, {
    title: input.title,
    color: input.color,
  });
}
async function deleteLabels(
  deps: CreateIssueMetaToolsParams,
  scope: CapabilityScope,
  input: LabelToolInput,
): Promise<unknown> {
  if (!input.confirm) {
    throw new Error('label action "delete" requires confirm=true');
  }
  if (input.labelIds !== undefined) {
    if (input.labelId !== undefined) {
      throw new Error('Provide either labelId or labelIds, not both');
    }
    const outcome = await runBatch(
      input.labelIds,
      'labelIds',
      async (labelId) => {
        await deps.issues.deleteLabel(scope, labelId);
        return { deleted: true };
      },
      (labelId, error) => ({ labelId, error }),
    );
    return { deleted: outcome.done, failed: outcome.failed };
  }
  if (input.labelId === undefined) {
    throw new Error('Provide labelId or a labelIds array');
  }
  await deps.issues.deleteLabel(scope, input.labelId);
  return { deleted: true };
}
async function runLabelTool(deps: CreateIssueMetaToolsParams, raw: unknown): Promise<unknown> {
  const scope = deps.resolveScope();
  const input = (raw ?? {}) as LabelToolInput;
  if (!hasLabelAction(input.action)) {
    throw new Error(invalidLabelActionError(input.action));
  }
  if (input.action === 'list') {
    return { items: await deps.issues.listLabels(scope) };
  }
  if (input.action === 'create') {
    return await createLabels(deps, scope, input);
  }
  return await deleteLabels(deps, scope, input);
}

const BOARD_LIST_DEFAULT_LIMIT = 50;
const BOARD_LIST_MAX_LIMIT = 200;

interface BoardListInput {
  boardId?: string;
  compact: boolean;
  limit: number;
  offset: number;
}

function parseBoardListInput(raw: unknown): { value: BoardListInput } | { error: string } {
  const input = (raw ?? {}) as Record<string, unknown>;
  if (input.boardId !== undefined && typeof input.boardId !== 'string') {
    return { error: 'boardId must be a string' };
  }
  const limit = input.limit === undefined ? BOARD_LIST_DEFAULT_LIMIT : input.limit;
  if (
    typeof limit !== 'number' ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > BOARD_LIST_MAX_LIMIT
  ) {
    return { error: limitError(BOARD_LIST_MAX_LIMIT) };
  }
  const offset = input.offset === undefined ? 0 : input.offset;
  if (typeof offset !== 'number' || !Number.isInteger(offset) || offset < 0) {
    return { error: 'offset must be an integer 0 or greater' };
  }
  return {
    value: {
      ...(input.boardId === undefined ? {} : { boardId: input.boardId }),
      compact: input.compact === true,
      limit,
      offset,
    },
  };
}

function compactBoard(board: IssueBoardRecord): Record<string, unknown> {
  const { rules, ...rest } = board;
  return { ...rest, ruleCount: rules.length };
}

async function listBoardsForTool(
  deps: CreateIssueMetaToolsParams,
  ctx: ToolContext,
  raw: unknown,
): Promise<unknown> {
  const parsed = parseBoardListInput(raw);
  if ('error' in parsed) {
    return parsed;
  }
  const input = parsed.value;
  const all = await deps.issues.listBoards(deps.resolveScope());
  const filtered =
    input.boardId === undefined ? all : all.filter((board) => board.id === input.boardId);
  if (input.boardId !== undefined && filtered.length === 0) {
    return {
      error: `issue board not found: ${input.boardId}; call issue_board_list without boardId for the board ids`,
    };
  }
  const items: unknown[] = input.compact ? filtered.map(compactBoard) : filtered;
  if (input.offset >= items.length && input.offset > 0) {
    return { error: offsetBeyondError(items.length, input.offset, 'boardId/compact') };
  }
  const page = buildBudgetedPage(items, {
    offset: input.offset,
    limit: input.limit,
    budget: toolOutputBudget(ctx),
  });
  return {
    count: page.count,
    total: page.total,
    offset: page.offset,
    limit: input.limit,
    items: page.rows,
    ...(page.nextOffset === undefined ? {} : { nextOffset: page.nextOffset }),
  };
}

export function createIssueMetaTools(deps: CreateIssueMetaToolsParams): ToolDefinition[] {
  return [
    tool('issue_board_list', {
      sideEffect: 'read',
      group: 'issues',
      description:
        'List issue boards with their statuses (per-column run-cap override maxRunsPerStatus, the column concurrency limit maxConcurrentRuns and the current terminal-run attempts of the cards sitting in each column), the board-default run cap (maxRunsPerStatus) and board concurrency limit (maxConcurrentRuns), owning unit (departmentId), and automation rules (trigger/conditions/actions triples). Optional boardId filters one board; compact=true omits rules and adds ruleCount; limit (1..200, default 50) and offset page the result { items, count, total, offset, limit, nextOffset? }.',
      input: {
        type: 'object',
        properties: {
          boardId: { type: 'string', minLength: 1 },
          compact: { type: 'boolean' },
          limit: { type: 'integer', minimum: 1, maximum: 200 },
          offset: { type: 'integer', minimum: 0 },
        },
        additionalProperties: false,
      },
      execute: (raw, ctx) => runGuard(async () => listBoardsForTool(deps, ctx, raw)),
    }),
    tool('source_list', {
      sideEffect: 'read',
      group: 'issues',
      description:
        'List sources an issue can bind to for its runs (issue_create/issue_update sourcePath). kind git means a git repository (defaultBranch given), folder means a plain directory. path is the absolute source root on this run host and is null when this host has no local copy. isDefault marks the organization default source, which is used when sourcePath is omitted; the issue location applies to every agent the issue is handed to.',
      input: { type: 'object' },
      execute: () =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          return { items: await deps.issues.listSources(scope) };
        }),
    }),
    tool('label', {
      group: 'issues',
      description: `Manage issue labels used for dispatch (column rules match status+label to an agent) by action. action "list": list existing labels as { items }. action "create": create labels (unique title, optional color) for dispatch rules — one title or a labels batch; a batch applies one by one and reports { created, labels, failed }. action "delete": delete dispatch labels — each is removed from all issues and column rules; this is irreversible, pass confirm=true; one labelId or a labelIds batch, a batch reports { deleted, failed }.`,
      sideEffect: 'destructive',
      sideEffectFor: labelSideEffectForInput,
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...LABEL_ACTIONS],
            description:
              'list = read labels; create = add one label or a labels batch; delete = remove labels (requires confirm=true).',
          },
          title: { type: 'string', description: 'create: label title (unique, case-insensitive).' },
          color: {
            type: 'string',
            description: `create: optional hex #RRGGBB or a palette name (${ENTITY_COLOR_NAMES.join(', ')}). Default gray.`,
          },
          labels: {
            type: 'array',
            description: 'create: batch of labels to create; mutually exclusive with title.',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                color: { type: 'string' },
              },
              required: ['title'],
            },
          },
          labelId: {
            type: 'string',
            description: 'delete: one label id from label action "list".',
          },
          labelIds: {
            type: 'array',
            description: 'delete: batch of label ids; mutually exclusive with labelId.',
            items: { type: 'string' },
          },
          confirm: {
            type: 'boolean',
            description: 'Required for action "delete"; must be true.',
          },
        },
        required: ['action'],
      },
      execute: async (raw) => runGuard(() => runLabelTool(deps, raw)),
    }),
    ...createBoardTools(deps),
    ...createIssueRuleTools(deps),
    ...createBoardStatusTools(deps),
  ];
}
