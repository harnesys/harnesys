import { Injectable } from '@harnesys/brix';
import type { FeedBlock, FeedEntryRefs, FeedSeverity } from '@harnesys/contracts';
import type { ApprovalRecord } from '../../domain/approval/approval.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import type { FeedEntryRecord } from '../../domain/feeds/feed.ts';
import { FeedStorePort } from '../../domain/feeds/feed-store.port.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { PublishFeedEntryUseCase } from './publish-feed-entry.use-case.ts';

const DIGEST_WINDOW_MS = 24 * 60 * 60 * 1000;
const RECENT_ENTRIES_LIMIT = 2000;
const PENDING_APPROVALS_LIMIT = 500;
const FIELDS_PER_CATEGORY = 5;
const LABEL_MAX = 120;
const VALUE_MAX = 500;
const DEFAULT_TIMEZONE = 'UTC';

const FAILED_EVENT_TYPES = new Set([
  'issue.execution_settled',
  'workflow.run_settled',
  'eval.run_settled',
]);

const COMPLETED_EVENT_TYPES = new Set([
  'issue.closed',
  'issue.execution_settled',
  'workflow.run_settled',
  'eval.run_settled',
  'approval.decided',
]);

export interface EnsureDailyDigestInput {
  orgId: string;
  now?: Date;
}

export interface EnsureDailyDigestResult {
  created: boolean;
  entryId: string;
  localDate: string;
}

function validTimeZone(timeZone: string | null | undefined): string {
  if (!timeZone) {
    return DEFAULT_TIMEZONE;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return timeZone;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

export function feedDigestLocalDate(timeZone: string | null | undefined, now: Date): string {
  const zone = validTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const values = new Map(parts.map((part) => [part.type, part.value]));
  const year = values.get('year') ?? '1970';
  const month = values.get('month') ?? '01';
  const day = values.get('day') ?? '01';
  return `${year}-${month}-${day}`;
}

export function isFeedDigestDue(timeZone: string | null | undefined, now: Date, hour = 8): boolean {
  const zone = validTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    hour: '2-digit',
  }).formatToParts(now);
  const localHour = Number(parts.find((part) => part.type === 'hour')?.value ?? '0');
  return localHour >= hour;
}

function clip(value: string, max = VALUE_MAX): string {
  if (value.length <= max) {
    return value;
  }
  return `${value.slice(0, max - 1)}…`;
}

interface DigestField {
  label: string;
  value: string;
  href?: string;
}

@Injectable()
export class FeedDailyDigestService {
  constructor(
    private readonly store: FeedStorePort,
    private readonly publisher: PublishFeedEntryUseCase,
    private readonly issues: IssueRepositoryPort,
    private readonly approvals: ApprovalStorePort,
    private readonly settings: OrgSettingsPort,
  ) {}

  async ensureDailyDigest(input: EnsureDailyDigestInput): Promise<EnsureDailyDigestResult> {
    const now = input.now ?? new Date();
    const { orgId } = input;
    const settings = await this.settings.load(orgId);
    const localDate = feedDigestLocalDate(settings.timezone, now);
    const dedupeKey = `digest:daily:${localDate}`;
    const existing = await this.store.findEntryByDedupeKey(orgId, dedupeKey);
    if (existing !== undefined) {
      return { created: false, entryId: existing.id, localDate };
    }

    const nowIso = now.toISOString();
    const windowStart = new Date(now.getTime() - DIGEST_WINDOW_MS).toISOString();
    const openIssues = (await this.issues.listByOrg(orgId)).filter(
      (issue) => issue.closedAt === null && issue.archivedAt === null,
    );
    const pendingApprovals = (
      await this.approvals.list(orgId, { status: 'pending', limit: PENDING_APPROVALS_LIMIT })
    ).filter((approval) => approval.archivedAt === null);
    const recentEntries = await this.store.listRecentEntries(orgId, RECENT_ENTRIES_LIMIT);
    const windowEntries = recentEntries.filter(
      (entry) => entry.createdAt >= windowStart && entry.createdAt <= nowIso,
    );
    const failed = windowEntries.filter(
      (entry) => FAILED_EVENT_TYPES.has(entry.eventType) && entry.severity === 'error',
    );
    const completed = windowEntries.filter(
      (entry) => COMPLETED_EVENT_TYPES.has(entry.eventType) && entry.severity === 'success',
    );

    const attention = pendingApprovals.length + failed.length;
    const severity: FeedSeverity = attention > 0 ? 'warning' : 'info';
    const title = `Daily digest — ${localDate}`;
    const body = digestBody({
      localDate,
      openIssues: openIssues.length,
      pendingApprovals: pendingApprovals.length,
      failed: failed.length,
      completed: completed.length,
    });

    const result = await this.publisher.execute({
      orgId,
      actorId: null,
      actorKind: 'system',
      actorLabel: 'Daily digest',
      eventType: 'digest.daily',
      title,
      body,
      blocks: digestBlocks({
        orgId,
        openIssues,
        pendingApprovals,
        failed,
        completed,
      }),
      severity,
      tags: ['daily', localDate],
      refs: {},
      occurredAt: nowIso,
      dedupeKey,
    });

    return { created: result.created, entryId: result.entryId, localDate };
  }
}

function digestBody(metrics: {
  localDate: string;
  openIssues: number;
  pendingApprovals: number;
  failed: number;
  completed: number;
}): string {
  return [
    `# Daily digest — ${metrics.localDate}`,
    '',
    `- Open issues: ${metrics.openIssues}`,
    `- Pending approvals: ${metrics.pendingApprovals}`,
    `- Failed runs (24h): ${metrics.failed}`,
    `- Completed (24h): ${metrics.completed}`,
  ].join('\n');
}

function digestBlocks(input: {
  orgId: string;
  openIssues: readonly IssueRecord[];
  pendingApprovals: readonly ApprovalRecord[];
  failed: readonly FeedEntryRecord[];
  completed: readonly FeedEntryRecord[];
}): FeedBlock[] {
  const { orgId, openIssues, pendingApprovals, failed, completed } = input;
  const attention = pendingApprovals.length + failed.length;
  const blocks: FeedBlock[] = [
    {
      type: 'status',
      label: attention > 0 ? `${attention} need attention` : 'All clear',
      tone: attention > 0 ? 'warning' : 'success',
    },
    {
      type: 'metrics',
      items: [
        { label: 'Open issues', value: String(openIssues.length) },
        { label: 'Pending approvals', value: String(pendingApprovals.length) },
        { label: 'Failed runs (24h)', value: String(failed.length) },
        { label: 'Completed (24h)', value: String(completed.length) },
      ],
    },
  ];

  const issueFields: DigestField[] = openIssues.slice(0, FIELDS_PER_CATEGORY).map((issue) => ({
    label: clip(issue.title, LABEL_MAX),
    value: clip(`${issue.statusKey} · ${String(issue.priority)}`),
    href: `/o/${orgId}/board/${issue.boardId}`,
  }));
  pushFields(blocks, issueFields);

  const approvalFields: DigestField[] = pendingApprovals
    .slice(0, FIELDS_PER_CATEGORY)
    .map((approval) => ({
      label: clip(approval.question.trim() || approval.kind, LABEL_MAX),
      value: clip(`${approval.kind} · ${approval.agentId}`),
    }));
  pushFields(blocks, approvalFields);

  const failedFields: DigestField[] = failed.slice(0, FIELDS_PER_CATEGORY).map((entry) => ({
    label: clip(entry.title, LABEL_MAX),
    value: clip(`${entry.eventType} · ${entry.actorLabel}`),
    ...hrefForEntry(orgId, entry.refs),
  }));
  pushFields(blocks, failedFields);

  const completedFields: DigestField[] = completed.slice(0, FIELDS_PER_CATEGORY).map((entry) => ({
    label: clip(entry.title, LABEL_MAX),
    value: clip(`${entry.eventType} · ${entry.actorLabel}`),
    ...hrefForEntry(orgId, entry.refs),
  }));
  pushFields(blocks, completedFields);

  blocks.push({
    type: 'link',
    label: 'Open desk',
    href: `/o/${orgId}/`,
    description: 'Open the org desk.',
  });

  return blocks;
}

function pushFields(blocks: FeedBlock[], fields: DigestField[]): void {
  if (fields.length === 0) {
    return;
  }
  blocks.push({ type: 'fields', fields });
}

function hrefForEntry(orgId: string, refs: FeedEntryRefs): { href?: string } {
  if (refs.issueId !== null && refs.boardId !== null) {
    return { href: `/o/${orgId}/board/${refs.boardId}` };
  }
  if (refs.workflowId !== null && refs.workflowRunId !== null) {
    return { href: `/o/${orgId}/workflows/${refs.workflowId}/runs/${refs.workflowRunId}` };
  }
  return {};
}
