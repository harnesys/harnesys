import { toolOutputBudget } from '../../application/tools/budgeted-page.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { IssueTrackerPort } from '../../ports/issue-tracker.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { ASSIGNEE_KINDS, ISSUE_TYPES } from './create-issue-tools.ts';
import { buildIssueListEnvelope, parseIssueListQuery } from './issue-list-query.ts';
import { runGuard } from './run-guard.ts';

export interface CreateIssueListToolParams {
  issues: IssueTrackerPort;
  resolveScope: () => CapabilityScope;
}

export function createIssueListTool(deps: CreateIssueListToolParams): ToolDefinition {
  return tool('issue_list', {
    sideEffect: 'read',
    group: 'issues',
    description: `List issues; filters: board, status, assignee actor or kind, label, priority, type, and query (full-text search over title and description, matching every word/prefix). Unknown boardId, statusKey or assigneeActorId return an error instead of an empty list. Archived issues are hidden unless includeArchived=true (use it for periodic review of finished work). Rows are sorted by sort (createdAt|updatedAt|priority|title, default createdAt) and dir (asc|desc, default asc) — the default createdAt asc order is deterministic, the newest card is the last row of the last page, never the storage order. The result is a budgeted page { filters, count, total, offset, items, nextOffset?, note? } of rows (actor refs carry no avatars); compact:true returns board-friendly summaries { id, title, statusKey, assignee, updatedAt } without descriptions or run detail, so a whole board fits in one page — use it for board overviews and issue_get for the full card. limit (integer 1..200, default 50) caps rows per page, offset picks the first matched row — pass the previous nextOffset until it is absent; an offset at or past total fails with the listing bounds error.`,
    input: {
      type: 'object',
      properties: {
        boardId: { type: 'string' },
        statusKey: {
          type: 'string',
          description: 'Board status key (see issue_board_list statuses)',
        },
        assigneeActorId: { type: 'string', description: 'Canonical actor id.' },
        assigneeKind: { type: 'string', enum: ASSIGNEE_KINDS },
        assigneeAgentId: { type: 'string', description: 'Deprecated agent filter alias.' },
        labelId: { type: 'string' },
        priority: { type: 'integer', minimum: 1, maximum: 4 },
        type: { type: 'string', enum: ISSUE_TYPES },
        query: {
          type: 'string',
          description:
            'Full-text search over issue title and description; all words must match as word prefixes (max 200 chars)',
        },
        includeArchived: {
          type: 'boolean',
          description: 'Include archived issues (default false)',
        },
        compact: {
          type: 'boolean',
          description:
            'Compact rows { id, title, statusKey, assignee, updatedAt } without description/run detail, for board overviews (default false: full rows)',
        },
        sort: {
          type: 'string',
          description:
            'Order key: createdAt (default) | updatedAt | priority | title; ties break by createdAt, then id',
        },
        dir: {
          type: 'string',
          description: 'Order direction: asc (default) | desc (reverses the sort key only)',
        },
        offset: {
          type: 'integer',
          minimum: 0,
          description: 'Index of the first matched row of this page, default 0; pass nextOffset',
        },
        limit: { type: 'integer', minimum: 1, maximum: 200 },
      },
    },
    execute: async (raw, ctx) =>
      runGuard(async () => {
        const scope = deps.resolveScope();
        const query = parseIssueListQuery(raw);
        if ('error' in query) {
          return query;
        }
        const items = await deps.issues.list(scope, query.value.filter);
        return buildIssueListEnvelope(items, query.value, toolOutputBudget(ctx));
      }),
  });
}
