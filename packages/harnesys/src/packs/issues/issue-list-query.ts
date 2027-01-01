import { MAX_ISSUE_SEARCH_QUERY_CHARS } from '@harnesys/contracts';
import {
  DEFAULT_ISSUE_LIST_DIR,
  DEFAULT_ISSUE_LIST_SORT,
  ISSUE_LIST_DIRS,
  ISSUE_LIST_SORTS,
} from '../../application/issue-list-order.ts';
import type { BudgetedPage } from '../../application/tools/budgeted-page.ts';
import {
  buildBudgetedPage,
  limitError,
  offsetBeyondError,
} from '../../application/tools/budgeted-page.ts';
import { DEFAULT_TOOL_OUTPUT_MAX_CHARS } from '../../constants.ts';
import type {
  AssigneeKind,
  IssueListDir,
  IssueListFilter,
  IssueListSort,
  IssueRecord,
  IssueType,
} from '../../ports/issue-tracker.ts';
import { type IssueToolActorRef, type IssueToolRow, toIssueToolRow } from './issue-tool-rows.ts';

const DEFAULT_ISSUE_LIST_LIMIT = 50;
const MAX_ISSUE_LIST_LIMIT = 200;

const EMPTY_LISTING_NOTE =
  'no issues match these filters; call issue_list() without filters or pass includeArchived:true to see archived cards';
const NARROW_WITH = 'narrow with boardId/statusKey/assigneeActorId/labelId/priority/type/query';

interface IssueListToolInput {
  boardId?: string;
  statusKey?: string;
  assigneeActorId?: string;
  assigneeKind?: AssigneeKind;
  assigneeAgentId?: string;
  labelId?: string;
  priority?: number;
  type?: IssueType;
  query?: string;
  includeArchived?: boolean;
  compact?: boolean;
  sort?: IssueListSort;
  dir?: IssueListDir;
  offset?: number;
  limit?: number;
}

interface IssueListQuery {
  filter: IssueListFilter;
  sort: IssueListSort;
  dir: IssueListDir;
  offset: number;
  limit: number;
  compact: boolean;
}

export interface IssueListCompactRow {
  id: string;
  title: string;
  statusKey: string;
  assignee: IssueToolActorRef | null;
  updatedAt: string;
}

export type IssueListRow = IssueToolRow | IssueListCompactRow;

export interface IssueListEnvelope {
  filters: Record<string, unknown>;
  count: number;
  total: number;
  offset: number;
  items: IssueListRow[];
  nextOffset?: number;
  note?: string;
}

type Validated<T> = { value: T } | { error: string };

function parseEnum<T>(value: unknown, fallback: T, set: readonly T[], field: string): Validated<T> {
  if (value === undefined) {
    return { value: fallback };
  }
  return (set as readonly unknown[]).includes(value)
    ? { value: value as T }
    : { error: `invalid ${field} ${JSON.stringify(value)}; valid: ${set.join(', ')}` };
}

function parseOptionalString(value: unknown, field: string): Validated<string | undefined> {
  if (value === undefined) {
    return { value: undefined };
  }
  if (typeof value !== 'string') {
    return { error: `${field} must be a string` };
  }
  return { value };
}

function parseSearchQuery(value: unknown): Validated<string | undefined> {
  if (value === undefined) {
    return { value: undefined };
  }
  if (typeof value !== 'string') {
    return { error: 'query must be a string' };
  }
  const query = value.trim();
  if (query.length > MAX_ISSUE_SEARCH_QUERY_CHARS) {
    return { error: `query must be at most ${MAX_ISSUE_SEARCH_QUERY_CHARS} characters` };
  }
  return { value: query.length > 0 ? query : undefined };
}

function parseNarrowing(input: IssueListToolInput): Validated<IssueListFilter> {
  const filter: IssueListFilter = {};
  for (const field of [
    'boardId',
    'statusKey',
    'assigneeActorId',
    'assigneeAgentId',
    'labelId',
  ] as const) {
    const value = parseOptionalString(input[field], field);
    if ('error' in value) {
      return value;
    }
    if (value.value !== undefined) {
      filter[field] = value.value;
    }
  }
  if (input.assigneeKind !== undefined) {
    filter.assigneeKind = input.assigneeKind;
  }
  if (input.priority !== undefined) {
    filter.priority = input.priority;
  }
  if (input.type !== undefined) {
    filter.type = input.type;
  }
  const search = parseSearchQuery(input.query);
  if ('error' in search) {
    return search;
  }
  if (search.value !== undefined) {
    filter.query = search.value;
  }
  if (input.includeArchived === true) {
    filter.includeArchived = true;
  }
  return { value: filter };
}

function parseWindow(input: IssueListToolInput): Validated<{ offset: number; limit: number }> {
  const limit = input.limit ?? DEFAULT_ISSUE_LIST_LIMIT;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_ISSUE_LIST_LIMIT) {
    return { error: limitError(MAX_ISSUE_LIST_LIMIT) };
  }
  const offset = input.offset ?? 0;
  if (!Number.isInteger(offset) || offset < 0) {
    return { error: 'offset must be an integer 0 or greater' };
  }
  return { value: { offset, limit } };
}

export function parseIssueListQuery(raw: unknown): Validated<IssueListQuery> {
  const input = (raw ?? {}) as IssueListToolInput;
  const narrowing = parseNarrowing(input);
  if ('error' in narrowing) {
    return narrowing;
  }
  const sort = parseEnum<IssueListSort>(
    input.sort,
    DEFAULT_ISSUE_LIST_SORT,
    ISSUE_LIST_SORTS,
    'sort',
  );
  if ('error' in sort) {
    return sort;
  }
  const dir = parseEnum<IssueListDir>(input.dir, DEFAULT_ISSUE_LIST_DIR, ISSUE_LIST_DIRS, 'dir');
  if ('error' in dir) {
    return dir;
  }
  const window = parseWindow(input);
  if ('error' in window) {
    return window;
  }
  return {
    value: {
      filter: { ...narrowing.value, sort: sort.value, dir: dir.value },
      sort: sort.value,
      dir: dir.value,
      offset: window.value.offset,
      limit: window.value.limit,
      compact: input.compact === true,
    },
  };
}

function compactRow(row: IssueToolRow): IssueListCompactRow {
  const { id, title, statusKey, assignee, updatedAt } = row;
  return { id, title, statusKey, assignee, updatedAt };
}

function echoFilters(query: IssueListQuery): Record<string, unknown> {
  const { filter, sort, dir } = query;
  return {
    ...(filter.boardId !== undefined ? { boardId: filter.boardId } : {}),
    ...(filter.statusKey !== undefined ? { statusKey: filter.statusKey } : {}),
    ...(filter.assigneeActorId !== undefined ? { assigneeActorId: filter.assigneeActorId } : {}),
    ...(filter.assigneeKind !== undefined ? { assigneeKind: filter.assigneeKind } : {}),
    ...(filter.assigneeAgentId !== undefined ? { assigneeAgentId: filter.assigneeAgentId } : {}),
    ...(filter.labelId !== undefined ? { labelId: filter.labelId } : {}),
    ...(filter.priority !== undefined ? { priority: filter.priority } : {}),
    ...(filter.type !== undefined ? { type: filter.type } : {}),
    ...(filter.query !== undefined ? { query: filter.query } : {}),
    ...(filter.includeArchived === true ? { includeArchived: true } : {}),
    ...(sort !== DEFAULT_ISSUE_LIST_SORT ? { sort } : {}),
    ...(dir !== DEFAULT_ISSUE_LIST_DIR ? { dir } : {}),
  };
}

function listingNote(page: BudgetedPage<IssueListRow>): string | undefined {
  if (page.total === 0) {
    return EMPTY_LISTING_NOTE;
  }
  if (page.count === page.total) {
    return undefined;
  }
  if (page.nextOffset !== undefined) {
    return `showing ${page.count} of ${page.total}; continue with offset=${page.nextOffset} or ${NARROW_WITH}`;
  }
  return `showing ${page.count} of ${page.total}; this is the last page`;
}

export function buildIssueListEnvelope(
  rows: readonly IssueRecord[],
  query: IssueListQuery,
  budget: number = DEFAULT_TOOL_OUTPUT_MAX_CHARS,
): IssueListEnvelope | { error: string } {
  const fullRows = rows.map(toIssueToolRow);
  const items: IssueListRow[] = query.compact ? fullRows.map(compactRow) : fullRows;
  if (items.length > 0 && query.offset >= items.length) {
    return {
      error: offsetBeyondError(items.length, query.offset, 'filters'),
    };
  }
  const page = buildBudgetedPage(items, {
    offset: query.offset,
    limit: query.limit,
    budget,
  });
  const note = listingNote(page);
  return {
    filters: echoFilters(query),
    count: page.count,
    total: page.total,
    offset: page.offset,
    items: page.rows,
    ...(page.nextOffset !== undefined ? { nextOffset: page.nextOffset } : {}),
    ...(note !== undefined ? { note } : {}),
  };
}
