import { beforeEach, describe, expect, test } from 'bun:test';
import type { ApprovalRecord } from '../../domain/approval/approval.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { CreateFeedUseCase } from './create-feed.use-case.ts';
import {
  emptyRefs,
  MemoryOrgSettings,
  makeApproval,
  makeIssue,
} from './feed-daily-digest.fixture.ts';
import {
  FeedDailyDigestService,
  feedDigestLocalDate,
  isFeedDigestDue,
} from './feed-daily-digest.service.ts';
import { ALICE, MemoryFeedStore, ORG, RecordingNotifier } from './feeds.use-case.fakes.ts';
import { facetsOf, feedBody, ruleWith } from './feeds.use-case.fixtures.ts';
import { PublishFeedEntryUseCase } from './publish-feed-entry.use-case.ts';

const NOW = new Date('2026-03-10T09:00:00.000Z');

let store: MemoryFeedStore;
let notifier: RecordingNotifier;
let service: FeedDailyDigestService;
let issueRows: IssueRecord[];
let approvalRows: ApprovalRecord[];
let approvalFilters: unknown[];
let settings: MemoryOrgSettings;
let createFeed: CreateFeedUseCase;

beforeEach(() => {
  store = new MemoryFeedStore();
  notifier = new RecordingNotifier();
  issueRows = [];
  approvalRows = [];
  approvalFilters = [];
  settings = new MemoryOrgSettings('UTC');
  const publisher = new PublishFeedEntryUseCase(store, notifier);
  createFeed = new CreateFeedUseCase(store, notifier);
  const issues = {
    listByOrg: async () => issueRows,
  } as never;
  const approvals = {
    list: async (_orgId: string, filter?: unknown) => {
      approvalFilters.push(filter);
      const status = (filter as { status?: string } | undefined)?.status;
      return status === undefined
        ? approvalRows
        : approvalRows.filter((approval) => approval.status === status);
    },
  } as never;
  service = new FeedDailyDigestService(store, publisher, issues, approvals, settings);
});

async function createDigestFeed() {
  return createFeed.execute({
    orgId: ORG,
    actorId: ALICE,
    canWrite: true,
    canManageShared: true,
    body: feedBody('org', ruleWith({ eventTypes: ['digest.daily'] }), 'Digests'),
  });
}

describe('FeedDailyDigestService', () => {
  test('publishes a digest with counts, blocks, links, dedupe key and tags', async () => {
    const feed = await createDigestFeed();
    issueRows = [
      makeIssue({ id: 'issue-open-1', title: 'Open one', statusKey: 'started', priority: 2 }),
      makeIssue({
        id: 'issue-open-2',
        title: 'Open two',
        boardId: 'board-2',
        statusKey: 'backlog',
        priority: 4,
      }),
      makeIssue({ id: 'issue-closed', closedAt: '2026-03-09T10:00:00.000Z' }),
      makeIssue({ id: 'issue-archived', archivedAt: '2026-03-09T10:00:00.000Z' }),
    ];
    approvalRows = [
      makeApproval({ id: 'approval-active', question: 'Allow deploy?', agentId: 'agent-7' }),
      makeApproval({ id: 'approval-archived', archivedAt: '2026-03-09T10:00:00.000Z' }),
      makeApproval({ id: 'approval-approved', status: 'approved' }),
    ];
    store.seedEntry({
      id: 'entry-failed-issue',
      eventType: 'issue.execution_settled',
      facets: facetsOf('issue.execution_settled', 'issues', 'error'),
      severity: 'error',
      title: 'Issue execution failed',
      actorLabel: 'agent-1',
      refs: { ...emptyRefs(), issueId: 'issue-open-1', boardId: 'board-1' },
      occurredAt: '2026-03-10T02:00:00.000Z',
      createdAt: '2026-03-10T02:00:00.000Z',
    });
    store.seedEntry({
      id: 'entry-failed-workflow',
      eventType: 'workflow.run_settled',
      facets: facetsOf('workflow.run_settled', 'workflows', 'error'),
      severity: 'error',
      title: 'Workflow run failed',
      actorLabel: 'Alice',
      refs: { ...emptyRefs(), workflowId: 'wf-1', workflowRunId: 'run-1' },
      occurredAt: '2026-03-10T03:00:00.000Z',
      createdAt: '2026-03-10T03:00:00.000Z',
    });
    store.seedEntry({
      id: 'entry-completed-issue',
      eventType: 'issue.closed',
      facets: facetsOf('issue.closed', 'issues', 'success'),
      severity: 'success',
      title: 'Issue closed',
      refs: { ...emptyRefs(), issueId: 'issue-closed', boardId: 'board-1' },
      occurredAt: '2026-03-10T04:00:00.000Z',
      createdAt: '2026-03-10T04:00:00.000Z',
    });
    store.seedEntry({
      id: 'entry-completed-approval',
      eventType: 'approval.decided',
      facets: facetsOf('approval.decided', 'approvals', 'success'),
      severity: 'success',
      title: 'Approval approved',
      occurredAt: '2026-03-10T05:00:00.000Z',
      createdAt: '2026-03-10T05:00:00.000Z',
    });
    store.seedEntry({
      id: 'entry-completed-eval',
      eventType: 'eval.run_settled',
      facets: facetsOf('eval.run_settled', 'evals', 'success'),
      severity: 'success',
      title: 'Eval completed',
      occurredAt: '2026-03-10T06:00:00.000Z',
      createdAt: '2026-03-10T06:00:00.000Z',
    });
    store.seedEntry({
      id: 'entry-old-failure',
      eventType: 'workflow.run_settled',
      facets: facetsOf('workflow.run_settled', 'workflows', 'error'),
      severity: 'error',
      title: 'Old failure',
      occurredAt: '2026-03-08T01:00:00.000Z',
      createdAt: '2026-03-08T01:00:00.000Z',
    });

    const result = await service.ensureDailyDigest({ orgId: ORG, now: NOW });
    expect(result.created).toBe(true);
    expect(result.localDate).toBe('2026-03-10');
    expect(approvalFilters).toEqual([{ status: 'pending', limit: 500 }]);

    const entry = await store.findEntry(ORG, result.entryId);
    expect(entry).toBeDefined();
    expect(entry?.eventType).toBe('digest.daily');
    expect(entry?.category).toBe('digests');
    expect(entry?.severity).toBe('warning');
    expect(entry?.title).toBe('Daily digest — 2026-03-10');
    expect(entry?.actorId).toBeNull();
    expect(entry?.actorKind).toBe('system');
    expect(entry?.actorLabel).toBe('Daily digest');
    expect(entry?.dedupeKey).toBe('digest:daily:2026-03-10');
    expect(entry?.facets.tags).toEqual(['daily', '2026-03-10']);
    expect(entry?.occurredAt).toBe(NOW.toISOString());
    expect(entry?.refs).toEqual(emptyRefs());
    expect(entry?.body).toContain('Open issues: 2');
    expect(entry?.body).toContain('Pending approvals: 1');
    expect(entry?.body).toContain('Failed runs (24h): 2');
    expect(entry?.body).toContain('Completed (24h): 3');

    expect(entry?.blocks[0]).toEqual({
      type: 'status',
      label: '3 need attention',
      tone: 'warning',
    });
    expect(entry?.blocks[1]).toEqual({
      type: 'metrics',
      items: [
        { label: 'Open issues', value: '2' },
        { label: 'Pending approvals', value: '1' },
        { label: 'Failed runs (24h)', value: '2' },
        { label: 'Completed (24h)', value: '3' },
      ],
    });
    expect(entry?.blocks[2]).toEqual({
      type: 'fields',
      fields: [
        {
          label: 'Open one',
          value: 'started · 2',
          href: `/o/${ORG}/board/board-1`,
        },
        {
          label: 'Open two',
          value: 'backlog · 4',
          href: `/o/${ORG}/board/board-2`,
        },
      ],
    });
    expect(entry?.blocks[3]).toEqual({
      type: 'fields',
      fields: [{ label: 'Allow deploy?', value: 'tool · agent-7' }],
    });
    expect(entry?.blocks[4]).toEqual({
      type: 'fields',
      fields: [
        {
          label: 'Workflow run failed',
          value: 'workflow.run_settled · Alice',
          href: `/o/${ORG}/workflows/wf-1/runs/run-1`,
        },
        {
          label: 'Issue execution failed',
          value: 'issue.execution_settled · agent-1',
          href: `/o/${ORG}/board/board-1`,
        },
      ],
    });
    expect(entry?.blocks[5]).toEqual({
      type: 'fields',
      fields: [
        { label: 'Eval completed', value: 'eval.run_settled · System' },
        { label: 'Approval approved', value: 'approval.decided · System' },
        {
          label: 'Issue closed',
          value: 'issue.closed · System',
          href: `/o/${ORG}/board/board-1`,
        },
      ],
    });
    expect(entry?.blocks[6]).toMatchObject({
      type: 'link',
      label: 'Open desk',
      href: `/o/${ORG}/`,
    });

    const entries = await store.listFeedEntries(ORG, feed.id, { limit: 10 });
    expect(entries.map((item) => item.id)).toEqual([result.entryId]);
  });

  test('an existing digest for the local date prevents duplicates', async () => {
    await createDigestFeed();
    const first = await service.ensureDailyDigest({ orgId: ORG, now: NOW });
    const second = await service.ensureDailyDigest({
      orgId: ORG,
      now: new Date('2026-03-10T15:00:00.000Z'),
    });
    expect(first.created).toBe(true);
    expect(second).toEqual({ created: false, entryId: first.entryId, localDate: '2026-03-10' });
    expect(store.entries.size).toBe(1);
  });

  test('empty data still produces an all-clear digest with zero metrics', async () => {
    await createDigestFeed();
    const result = await service.ensureDailyDigest({ orgId: ORG, now: NOW });
    const entry = await store.findEntry(ORG, result.entryId);
    expect(entry?.severity).toBe('info');
    expect(entry?.blocks[0]).toEqual({ type: 'status', label: 'All clear', tone: 'success' });
    expect(entry?.blocks[1]).toEqual({
      type: 'metrics',
      items: [
        { label: 'Open issues', value: '0' },
        { label: 'Pending approvals', value: '0' },
        { label: 'Failed runs (24h)', value: '0' },
        { label: 'Completed (24h)', value: '0' },
      ],
    });
    expect(entry?.blocks.filter((block) => block.type === 'fields')).toHaveLength(0);
    expect(entry?.body).toContain('Open issues: 0');
  });

  test('uses the org timezone for local date and dedupe key', async () => {
    settings = new MemoryOrgSettings('Europe/Moscow');
    const publisher = new PublishFeedEntryUseCase(store, notifier);
    const issues = { listByOrg: async () => [] } as never;
    const approvals = { list: async () => [] } as never;
    const moscow = new FeedDailyDigestService(store, publisher, issues, approvals, settings);
    await createDigestFeed();
    const result = await moscow.ensureDailyDigest({
      orgId: ORG,
      now: new Date('2026-03-10T22:30:00.000Z'),
    });
    expect(result.localDate).toBe('2026-03-11');
    const entry = await store.findEntry(ORG, result.entryId);
    expect(entry?.dedupeKey).toBe('digest:daily:2026-03-11');
    expect(entry?.facets.tags).toEqual(['daily', '2026-03-11']);
  });

  test('local date and due helpers respect timezone and fall back to UTC', () => {
    const nearMidnight = new Date('2026-03-10T22:30:00.000Z');
    expect(feedDigestLocalDate('UTC', nearMidnight)).toBe('2026-03-10');
    expect(feedDigestLocalDate('Europe/Moscow', nearMidnight)).toBe('2026-03-11');
    expect(feedDigestLocalDate('Not/AZone', nearMidnight)).toBe('2026-03-10');

    expect(isFeedDigestDue('UTC', new Date('2026-03-10T07:59:00.000Z'))).toBe(false);
    expect(isFeedDigestDue('UTC', new Date('2026-03-10T08:00:00.000Z'))).toBe(true);
    expect(isFeedDigestDue('Europe/Moscow', new Date('2026-03-10T04:59:00.000Z'))).toBe(false);
    expect(isFeedDigestDue('Europe/Moscow', new Date('2026-03-10T05:00:00.000Z'))).toBe(true);
    expect(isFeedDigestDue('UTC', new Date('2026-03-10T08:00:00.000Z'), 9)).toBe(false);
    expect(isFeedDigestDue('Not/AZone', new Date('2026-03-10T08:00:00.000Z'))).toBe(true);
  });
});
