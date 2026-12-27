import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  BoardTemplateKey,
  IssueBoardCreateInput,
  IssueBoardUpdateInput,
  IssueTrackerPort,
} from '../../ports/issue-tracker.ts';
import { type SideEffect, type ToolDefinition, tool } from '../../ports/tools.ts';
import { runGuard } from './run-guard.ts';

export interface CreateBoardToolsParams {
  issues: IssueTrackerPort;
  resolveScope: () => CapabilityScope;
}

export const BOARD_ACTIONS = ['create', 'update', 'archive', 'delete', 'unit_set'] as const;
export type BoardAction = (typeof BOARD_ACTIONS)[number];
const BOARD_TEMPLATES = ['dev', 'simple', 'crm', 'blank'] as const;

interface BoardToolInput {
  action?: unknown;
  boardId?: string;
  name?: string;
  description?: string;
  color?: string;
  icon?: string;
  template?: unknown;
  maxRunsPerStatus?: number;
  maxConcurrentRuns?: number | null;
  departmentId?: unknown;
  archived?: boolean;
  confirm?: boolean;
}

function hasBoardAction(value: unknown): value is BoardAction {
  return typeof value === 'string' && (BOARD_ACTIONS as readonly unknown[]).includes(value);
}

function isBoardTemplate(value: unknown): value is BoardTemplateKey {
  return typeof value === 'string' && (BOARD_TEMPLATES as readonly string[]).includes(value);
}

function invalidBoardActionError(action: unknown): string {
  const shown = JSON.stringify(action) ?? String(action);
  return `unknown action: ${shown}; valid actions: ${BOARD_ACTIONS.join(', ')}. Use action "create" to create a board, "update" to edit board fields, "archive" to archive or restore it, "delete" to remove the board and its issues permanently (confirm=true), or "unit_set" to set or clear the board owning unit.`;
}

function requireBoardId(action: BoardAction, input: BoardToolInput): string {
  if (typeof input.boardId !== 'string' || input.boardId.trim() === '') {
    throw new Error(
      `board action "${action}" requires boardId (a board id from issue_board_list); retry with a valid boardId.`,
    );
  }
  return input.boardId;
}

function boardCreateBody(input: IssueBoardCreateInput): IssueBoardCreateInput {
  return {
    name: input.name,
    template: input.template,
    ...(input.description !== undefined ? { description: input.description } : {}),
    ...(input.color !== undefined ? { color: input.color } : {}),
    ...(input.icon !== undefined ? { icon: input.icon } : {}),
    ...(input.maxRunsPerStatus !== undefined ? { maxRunsPerStatus: input.maxRunsPerStatus } : {}),
    ...(input.maxConcurrentRuns !== undefined
      ? { maxConcurrentRuns: input.maxConcurrentRuns }
      : {}),
  };
}

function boardUpdatePatch(input: IssueBoardUpdateInput): IssueBoardUpdateInput {
  return {
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.description !== undefined ? { description: input.description } : {}),
    ...(input.color !== undefined ? { color: input.color } : {}),
    ...(input.icon !== undefined ? { icon: input.icon } : {}),
    ...(input.maxRunsPerStatus !== undefined ? { maxRunsPerStatus: input.maxRunsPerStatus } : {}),
    ...(input.maxConcurrentRuns !== undefined
      ? { maxConcurrentRuns: input.maxConcurrentRuns }
      : {}),
  };
}

async function executeBoardCreate(
  deps: CreateBoardToolsParams,
  scope: CapabilityScope,
  input: BoardToolInput,
): Promise<unknown> {
  if (typeof input.name !== 'string' || !isBoardTemplate(input.template)) {
    throw new Error(
      `board action "create" requires name (string) and template (one of: ${BOARD_TEMPLATES.join(', ')}); retry with both.`,
    );
  }
  return await deps.issues.createBoard(
    scope,
    boardCreateBody({
      name: input.name,
      template: input.template,
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.color !== undefined ? { color: input.color } : {}),
      ...(input.icon !== undefined ? { icon: input.icon } : {}),
      ...(input.maxRunsPerStatus !== undefined ? { maxRunsPerStatus: input.maxRunsPerStatus } : {}),
      ...(input.maxConcurrentRuns !== undefined
        ? { maxConcurrentRuns: input.maxConcurrentRuns }
        : {}),
    }),
  );
}

async function executeBoardUpdate(
  deps: CreateBoardToolsParams,
  scope: CapabilityScope,
  boardId: string,
  input: BoardToolInput,
): Promise<unknown> {
  return await deps.issues.updateBoard(
    scope,
    boardId,
    boardUpdatePatch({
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.color !== undefined ? { color: input.color } : {}),
      ...(input.icon !== undefined ? { icon: input.icon } : {}),
      ...(input.maxRunsPerStatus !== undefined ? { maxRunsPerStatus: input.maxRunsPerStatus } : {}),
      ...(input.maxConcurrentRuns !== undefined
        ? { maxConcurrentRuns: input.maxConcurrentRuns }
        : {}),
    }),
  );
}

async function executeBoardUnitSet(
  deps: CreateBoardToolsParams,
  scope: CapabilityScope,
  boardId: string,
  input: BoardToolInput,
): Promise<unknown> {
  if (
    input.departmentId === undefined ||
    (typeof input.departmentId !== 'string' && input.departmentId !== null)
  ) {
    throw new Error(
      'board action "unit_set" requires departmentId (an existing unit id from org_directory, or null to clear); retry with departmentId.',
    );
  }
  return await deps.issues.updateBoard(scope, boardId, {
    departmentId: input.departmentId,
  });
}

async function executeBoardArchive(
  deps: CreateBoardToolsParams,
  scope: CapabilityScope,
  boardId: string,
  input: BoardToolInput,
): Promise<unknown> {
  return await deps.issues.setBoardArchive(scope, boardId, input.archived ?? true);
}

async function executeBoardDelete(
  deps: CreateBoardToolsParams,
  scope: CapabilityScope,
  boardId: string,
  input: BoardToolInput,
): Promise<unknown> {
  if (!input.confirm) {
    throw new Error('board action "delete" requires confirm=true');
  }
  await deps.issues.deleteBoard(scope, boardId);
  return { deleted: true };
}

async function runBoardTool(deps: CreateBoardToolsParams, raw: unknown): Promise<unknown> {
  const input = (raw ?? {}) as BoardToolInput;
  const action = input.action;
  if (!hasBoardAction(action)) {
    throw new Error(invalidBoardActionError(action));
  }
  const scope = deps.resolveScope();
  if (action === 'create') {
    return await executeBoardCreate(deps, scope, input);
  }
  const boardId = requireBoardId(action, input);
  if (action === 'update') {
    return await executeBoardUpdate(deps, scope, boardId, input);
  }
  if (action === 'unit_set') {
    return await executeBoardUnitSet(deps, scope, boardId, input);
  }
  if (action === 'archive') {
    return await executeBoardArchive(deps, scope, boardId, input);
  }
  return await executeBoardDelete(deps, scope, boardId, input);
}

function boardSideEffect(action: unknown): SideEffect {
  return action === 'delete' ? 'destructive' : 'write';
}

export function createBoardTools(deps: CreateBoardToolsParams): ToolDefinition[] {
  return [
    tool('board', {
      sideEffect: 'destructive',
      sideEffectFor: (input) => boardSideEffect((input as BoardToolInput | undefined)?.action),
      group: 'issues',
      description:
        'Create and manage an issue board by action. action "create": create a board from a template (dev | simple | crm | blank) with name, optional description/color/icon, board-default run cap (maxRunsPerStatus) and board concurrency limit (maxConcurrentRuns). action "update": edit board fields (name/description/color/icon, board-default run cap maxRunsPerStatus and board concurrency limit maxConcurrentRuns); columns go through board_status (action add/update/remove/reorder), the owning unit through action "unit_set", and rules through board_rule_save / board_rule_delete. action "unit_set": set or clear the owning unit (departmentId) — issue escalation starts at that unit and walks its ancestors; without one it falls back to the assignee primary unit; resolve departmentId via org_directory (unit id, not name); issue_board_list shows the current departmentId; existing columns, rules and issues are not rewritten. action "archive": hide a board from the active board list without deleting it — archived=true (default) archives, archived=false restores; its issues, columns and rules are unchanged and stay readable through issue_board_list (which lists archived boards too) and the issue tools. action "delete": delete a board together with all its issues — irreversible, pass confirm=true; use it only when the board and its issues are truly unwanted. create/update/unit_set/archive return the board; delete returns { deleted: true }.',
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...BOARD_ACTIONS],
            description:
              'create = create a board (needs name and template); update = edit board fields (needs boardId); archive = archive or restore a board (needs boardId; archived defaults true); delete = delete a board and all its issues (destructive, needs boardId and confirm=true); unit_set = set or clear the board owning unit (needs boardId and departmentId).',
          },
          boardId: {
            type: 'string',
            description:
              'Board id from issue_board_list. Required for update, archive, delete and unit_set.',
          },
          name: { type: 'string', description: 'create/update: board name. Required for create.' },
          description: { type: 'string', description: 'create/update: board description.' },
          color: { type: 'string', description: 'create/update: board color.' },
          icon: { type: 'string', description: 'create/update: board icon.' },
          template: {
            type: 'string',
            enum: [...BOARD_TEMPLATES],
            description: 'create: board template; required for create.',
          },
          maxRunsPerStatus: {
            type: 'integer',
            minimum: 1,
            description:
              'Board-default run cap (default 10 on create; omitted on update keeps the current value): automatic dispatch into a column is suppressed once the column has this many terminal runs (cancelled counts, in-flight does not); an explicit action (issue_redispatch, explicit issue_assign, a rule redispatch or a move to another status) lifts the cap once. Per-column overrides set via board_status (action add/update) fall back to this default when null.',
          },
          maxConcurrentRuns: {
            oneOf: [{ type: 'integer', minimum: 1 }, { type: 'null' }],
            description:
              'Board concurrency limit: how many card runs this board may have admitted at once. A card run over the limit is created as waiting with reason "capacity" and starts when a slot frees. Omitted or null means no board limit on create; null removes the board limit and omitted keeps the current value on update. The effective limit is the lowest of organization, board, column and agent.',
          },
          departmentId: {
            oneOf: [{ type: 'string' }, { type: 'null' }],
            description: 'unit_set: existing unit id; null clears the owning unit.',
          },
          archived: {
            type: 'boolean',
            description: 'archive: true (default) archives, false restores the board.',
          },
          confirm: {
            type: 'boolean',
            description: 'Required for action "delete"; must be true.',
          },
        },
        required: ['action'],
        additionalProperties: false,
      },
      execute: async (raw) => runGuard(() => runBoardTool(deps, raw)),
    }),
  ];
}
