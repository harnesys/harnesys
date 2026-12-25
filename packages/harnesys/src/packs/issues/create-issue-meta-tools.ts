import { ENTITY_COLOR_NAMES } from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  IssueBoardCreateInput,
  IssueBoardUpdateInput,
  IssueTrackerPort,
} from '../../ports/issue-tracker.ts';
import { type SideEffect, type ToolDefinition, tool } from '../../ports/tools.ts';
import { runBatch } from './batch.ts';
import { createBoardStatusTools } from './create-board-status-tools.ts';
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
export function createIssueMetaTools(deps: CreateIssueMetaToolsParams): ToolDefinition[] {
  return [
    tool('issue_board_list', {
      group: 'issues',
      description:
        'List issue boards with their statuses (per-column run-cap override maxRunsPerStatus, the column concurrency limit maxConcurrentRuns and the current terminal-run attempts of the cards sitting in each column), the board-default run cap (maxRunsPerStatus) and board concurrency limit (maxConcurrentRuns), owning unit (departmentId), and automation rules (trigger/conditions/actions triples).',
      input: { type: 'object' },
      execute: () =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          return { items: await deps.issues.listBoards(scope) };
        }),
    }),
    tool('source_list', {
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
    tool('board_create', {
      group: 'issues',
      description:
        'Create an issue board from a template (dev | simple | crm | blank). Name, optional description/color/icon, board-default run cap (maxRunsPerStatus) and board concurrency limit (maxConcurrentRuns).',
      input: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          description: { type: 'string' },
          color: { type: 'string' },
          icon: { type: 'string' },
          template: { type: 'string', enum: ['dev', 'simple', 'crm', 'blank'] },
          maxRunsPerStatus: {
            type: 'integer',
            minimum: 1,
            description:
              'Board-default run cap (default 10): automatic dispatch into a column is suppressed once the column has this many terminal runs (cancelled counts, in-flight does not); an explicit action (issue_redispatch, explicit issue_assign, a rule redispatch or a move to another status) lifts the cap once. Per-column overrides set via board_status (action add/update) fall back to this default when null.',
          },
          maxConcurrentRuns: {
            oneOf: [{ type: 'integer', minimum: 1 }, { type: 'null' }],
            description:
              'Board concurrency limit: how many card runs this board may have admitted at once. A card run over the limit is created as waiting with reason "capacity" and starts when a slot frees. Omitted or null means no board limit; the effective limit is the lowest of organization, board, column and agent.',
          },
        },
        required: ['name', 'template'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as IssueBoardCreateInput;
          return await deps.issues.createBoard(scope, boardCreateBody(input));
        }),
    }),
    tool('board_update', {
      group: 'issues',
      description:
        'Edit board fields (name/description/color/icon, the board-default run cap maxRunsPerStatus and the board concurrency limit maxConcurrentRuns).',
      input: {
        type: 'object',
        properties: {
          boardId: { type: 'string' },
          name: { type: 'string' },
          description: { type: 'string' },
          color: { type: 'string' },
          icon: { type: 'string' },
          maxRunsPerStatus: {
            type: 'integer',
            minimum: 1,
            description:
              'Board-default run cap: automatic dispatch into a column is suppressed once the column has this many terminal runs (cancelled counts, in-flight does not); an explicit action (issue_redispatch, explicit issue_assign, a rule redispatch or a move to another status) lifts the cap once. Per-column overrides set via board_status (action add/update) fall back to this default when null. Omitted keeps the current value.',
          },
          maxConcurrentRuns: {
            oneOf: [{ type: 'integer', minimum: 1 }, { type: 'null' }],
            description:
              'Board concurrency limit: how many card runs this board may have admitted at once. A card run over the limit is created as waiting with reason "capacity" and starts when a slot frees. null removes the board limit; omitted keeps the current value. The effective limit is the lowest of organization, board, column and agent.',
          },
        },
        required: ['boardId'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as IssueBoardUpdateInput & { boardId: string };
          return await deps.issues.updateBoard(scope, input.boardId, boardUpdatePatch(input));
        }),
    }),
    tool('board_unit_set', {
      group: 'issues',
      description:
        'Set or clear the owning unit of a board (departmentId). Issue escalation starts at that unit and walks its ancestors; without one it falls back to the assignee primary unit. Resolve departmentId via org_directory (unit id, not name); issue_board_list shows the current departmentId. Existing columns, rules and issues are not rewritten. Returns the updated board.',
      input: {
        type: 'object',
        properties: {
          boardId: { type: 'string', description: 'Board id from issue_board_list.' },
          departmentId: {
            oneOf: [{ type: 'string' }, { type: 'null' }],
            description: 'Existing unit id; null clears the owning unit.',
          },
        },
        required: ['boardId', 'departmentId'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as { boardId: string; departmentId: string | null };
          return await deps.issues.updateBoard(scope, input.boardId, {
            departmentId: input.departmentId,
          });
        }),
    }),
    ...createIssueRuleTools(deps),
    ...createBoardStatusTools(deps),
    tool('board_archive', {
      group: 'issues',
      description:
        'Hide a board from the active board list without deleting it: archived=true (default) archives, archived=false restores. Its issues, columns and rules are unchanged and stay readable through issue_board_list (which lists archived boards too) and the issue tools. Use board_delete only when the board and its issues are truly unwanted.',
      input: {
        type: 'object',
        properties: {
          boardId: { type: 'string' },
          archived: {
            type: 'boolean',
            description: 'true (default) archives, false restores the board',
          },
        },
        required: ['boardId'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as { boardId: string; archived?: boolean };
          return await deps.issues.setBoardArchive(scope, input.boardId, input.archived ?? true);
        }),
    }),
    tool('board_delete', {
      group: 'issues',
      description:
        'Delete a board together with all its issues. This is irreversible: pass confirm=true.',
      input: {
        type: 'object',
        properties: { boardId: { type: 'string' }, confirm: { type: 'boolean' } },
        required: ['boardId', 'confirm'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as { boardId: string; confirm: boolean };
          if (!input.confirm) {
            throw new Error('board_delete requires confirm=true');
          }
          await deps.issues.deleteBoard(scope, input.boardId);
          return { deleted: true };
        }),
    }),
  ];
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
