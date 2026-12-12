import type {
  ActorRef,
  AssignmentReason,
  IssueAttachmentKind,
  IssueCommentAuthorType,
  IssueDependencyType,
  IssueFireOutcome,
  IssueFireReason,
  IssueFireTrailEntry,
  IssuePriority,
  IssueType,
} from '@harnesys/contracts';
import { zoneOffsetMinutes } from '../usage/daily-budget.ts';
import { IssueValidationException } from './issue.error.ts';

export interface IssueRecord {
  id: string;
  orgId: string;
  boardId: string;
  title: string;
  description: string;
  statusKey: string;
  priority: IssuePriority;
  type: IssueType;
  assigneeAgentId: string | null;
  assigneeActorId: string | null;
  assignee: ActorRef | null;
  assignedByActorId: string | null;
  assignedBy: ActorRef | null;
  assignedAt: string | null;
  createdByActorId: string | null;
  createdBy: ActorRef | null;
  labels: string[];
  parentIssueId: string | null;
  startDate: string | null;
  dueDate: string | null;
  closedAt: string | null;
  fireTrail: IssueFireTrailEntry[];
  blockedReason: string | null;
  retryAt: string | null;
  sourceId: string | null;
  workspaceSubpath: string | null;
  branch: string | null;
  worktreeOnStatus: string | null;
  archivedAt: string | null;
  statusEnteredAt?: string | null;
  clientKey?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface IssueInsert {
  id: string;
  orgId: string;
  boardId: string;
  title: string;
  description: string;
  statusKey: string;
  priority: IssuePriority;
  type: IssueType;
  createdByActorId: string | null;
  labels: string[];
  parentIssueId: string | null;
  startDate: string | null;
  dueDate: string | null;
  closedAt: string | null;
  fireTrail: IssueFireTrailEntry[];
  blockedReason?: string | null;
  retryAt?: string | null;
  sourceId: string | null;
  workspaceSubpath: string | null;
  branch: string | null;
  worktreeOnStatus: string | null;
  archivedAt: string | null;
  clientKey?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface IssueBoardWindowQuery {
  boardId: string;
  from: string;
  to: string;
  statusKey?: string;
  limit: number;
  offset: number;
}

export interface IssueBoardWindowPage {
  items: IssueRecord[];
  total: number;
}

export function issueBoardWindowPage(
  rows: readonly IssueRecord[],
  orgId: string,
  query: IssueBoardWindowQuery,
): IssueBoardWindowPage {
  const matched = rows
    .filter((row) => row.orgId === orgId && row.boardId === query.boardId)
    .filter((row) => row.createdAt >= query.from && row.createdAt <= query.to)
    .filter((row) => query.statusKey === undefined || row.statusKey === query.statusKey)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  return {
    items: matched.slice(query.offset, query.offset + query.limit),
    total: matched.length,
  };
}

export type IssuePatch = Partial<{
  boardId: string;
  title: string;
  description: string;
  statusKey: string;
  priority: IssuePriority;
  type: IssueType;
  labels: string[];
  parentIssueId: string | null;
  startDate: string | null;
  dueDate: string | null;
  closedAt: string | null;
  fireTrail: IssueFireTrailEntry[];
  blockedReason: string | null;
  retryAt: string | null;
  sourceId: string | null;
  workspaceSubpath: string | null;
  branch: string | null;
  worktreeOnStatus: string | null;
  archivedAt: string | null;
  updatedAt: string;
}>;

export interface IssueCommentRecord {
  id: string;
  orgId: string;
  issueId: string;
  authorType: IssueCommentAuthorType;
  authorAgentId: string | null;
  authorActorId: string | null;
  author: ActorRef | null;
  body: string;
  createdAt: string;
}

export interface IssueCommentInsert {
  id: string;
  orgId: string;
  issueId: string;
  authorType: IssueCommentAuthorType;
  authorAgentId: string | null;
  authorActorId: string | null;
  body: string;
  createdAt: string;
}

export interface IssueAssignmentInput {
  orgId: string;
  issueId: string;
  fromActorId: string | null;
  toActorId: string | null;
  byActorId: string | null;
  reason: AssignmentReason;
  ruleId?: string | null;
  escalationEventId?: string | null;
  note?: string | null;
  at: string;
}

export interface IssueDependencyRecord {
  orgId: string;
  issueId: string;
  dependsOnIssueId: string;
  type: IssueDependencyType;
  createdAt: string;
}

export interface IssueDependencyInsert {
  orgId: string;
  issueId: string;
  dependsOnIssueId: string;
  type: IssueDependencyType;
  createdAt: string;
}

export type IssueAttachmentMediaKind = 'image' | 'audio' | 'video' | 'file';

export interface IssueAttachmentRecord {
  id: string;
  orgId: string;
  issueId: string;
  kind: IssueAttachmentKind;
  name: string;
  mediaType: string;
  kindMedia: IssueAttachmentMediaKind;
  sizeBytes: number;
  path: string | null;
  sourceId: string | null;
  sourcePath: string | null;
  createdAt: string;
}

export type {
  IssueAttachmentKind,
  IssueCommentAuthorType,
  IssueDependencyType,
  IssueFireOutcome,
  IssueFireReason,
  IssueFireTrailEntry,
  IssuePriority,
  IssueType,
};

export const ISSUE_FIRE_TRAIL_LIMIT = 10;

export type IssueDateEdge = 'start' | 'due';

const ISSUE_DAY_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 24 * 60 * 60 * 1000;

function localDayEdgeUtc(value: string, edge: IssueDateEdge, timeZone: string): number | null {
  const match = ISSUE_DAY_KEY_PATTERN.exec(value);
  if (match === null) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const localMidnight = Date.UTC(year, month - 1, day);
  const check = new Date(localMidnight);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  const wallClock = edge === 'start' ? localMidnight : localMidnight + DAY_MS - 1;
  let candidate = wallClock;
  for (let step = 0; step < 4; step += 1) {
    const next = wallClock - zoneOffsetMinutes(timeZone, new Date(candidate)) * 60_000;
    if (next === candidate) {
      break;
    }
    candidate = next;
  }
  return candidate;
}

export function issueDateInstant(
  value: string,
  edge: IssueDateEdge,
  timeZone: string,
): number | null {
  const trimmed = value.trim();
  if (ISSUE_DAY_KEY_PATTERN.test(trimmed)) {
    return localDayEdgeUtc(trimmed, edge, timeZone);
  }
  const timestamp = Date.parse(trimmed);
  return Number.isFinite(timestamp) ? timestamp : null;
}

export function normalizeIssueDate(
  value: string | null,
  edge: IssueDateEdge,
  timeZone: string,
): string | null {
  if (value === null || value.trim() === '') {
    return null;
  }
  const instant = issueDateInstant(value, edge, timeZone);
  if (instant === null) {
    throw new IssueValidationException(`invalid issue date: ${value}`);
  }
  return new Date(instant).toISOString();
}

export function issueDateRangeError(
  startDate: string | null,
  dueDate: string | null,
  timeZone: string,
): string | null {
  if (startDate === null || dueDate === null) {
    return null;
  }
  const start = issueDateInstant(startDate, 'start', timeZone);
  const due = issueDateInstant(dueDate, 'due', timeZone);
  if (start === null || due === null) {
    return null;
  }
  return start > due ? 'startDate must not be after dueDate' : null;
}

export function appendFireTrail(
  trail: IssueFireTrailEntry[],
  entry: IssueFireTrailEntry,
): IssueFireTrailEntry[] {
  return [...trail, entry].slice(-ISSUE_FIRE_TRAIL_LIMIT);
}

export function statusEnteredAtForPatch(
  patch: IssuePatch,
  currentStatusKey: string,
  at: string,
): string | undefined {
  if (patch.statusKey === undefined || patch.statusKey === currentStatusKey) {
    return undefined;
  }
  return at;
}
