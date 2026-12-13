import { ENTITY_COLOR_NAMES } from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  IssueBoardCreateInput,
  IssueBoardUpdateInput,
  IssueTrackerPort,
} from '../../ports/issue-tracker.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { runBatch } from './batch.ts';
import { createBoardStatusTools } from './create-board-status-tools.ts';
import { createIssueRuleTools } from './create-issue-rule-tools.ts';
import { runGuard } from './run-guard.ts';
export interface CreateIssueMetaToolsParams {
  issues: IssueTrackerPort;
  resolveScope: () => CapabilityScope;
}
interface LabelCreateEntry {
  title: string;
  color?: string;
}
interface LabelCreateToolInput extends Partial<LabelCreateEntry> {
  labels?: LabelCreateEntry[];
}
interface LabelDeleteToolInput {
  labelId?: string;
  labelIds?: string[];
  confirm: boolean;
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
    tool('label_list', {
      group: 'issues',
      description:
        'List issue labels used for dispatch (column rules match status+label to an agent).',
      input: { type: 'object' },
      execute: () =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          return { items: await deps.issues.listLabels(scope) };
        }),
    }),
    tool('label_create', {
      group: 'issues',
      description: `Create issue labels (unique title, optional color) for dispatch rules: one title or a labels batch. A batch applies one by one and reports { created, labels, failed }.`,
      input: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          color: {
            type: 'string',
            description: `Optional: hex #RRGGBB or a palette name (${ENTITY_COLOR_NAMES.join(', ')}). Default gray.`,
          },
          labels: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                color: { type: 'string' },
              },
              required: ['title'],
            },
          },
        },
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as LabelCreateToolInput;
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
        }),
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
              'Board-default run cap (default 10): automatic dispatch into a column is suppressed once the column has this many terminal runs (cancelled counts, in-flight does not); an explicit action (issue_redispatch, explicit issue_assign, a rule redispatch or a move to another status) lifts the cap once. Per-column overrides set via board_status_add/board_status_update fall back to this default when null.',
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
              'Board-default run cap: automatic dispatch into a column is suppressed once the column has this many terminal runs (cancelled counts, in-flight does not); an explicit action (issue_redispatch, explicit issue_assign, a rule redispatch or a move to another status) lifts the cap once. Per-column overrides set via board_status_add/board_status_update fall back to this default when null. Omitted keeps the current value.',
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
    tool('label_delete', {
      group: 'issues',
      description: `Delete dispatch labels. Each is removed from all issues and column rules. This is irreversible: pass confirm=true. One labelId or a labelIds batch; a batch reports { deleted, failed }.`,
      input: {
        type: 'object',
        properties: {
          labelId: { type: 'string' },
          labelIds: { type: 'array', items: { type: 'string' } },
          confirm: { type: 'boolean' },
        },
        required: ['confirm'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as LabelDeleteToolInput;
          if (!input.confirm) {
            throw new Error('label_delete requires confirm=true');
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
