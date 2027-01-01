import { describe, expect, test } from 'bun:test';
import type { FeedBlock, FeedEntry } from '@harnesys/contracts';
import { buildDigestView } from './feed-digest';

function makeDigest(blocks: FeedBlock[]): FeedEntry {
  return {
    id: 'digest',
    eventType: 'digest.daily',
    category: 'digests',
    title: 'Daily digest — 2026-12-31',
    body: '',
    blocks,
    severity: 'warning',
    facets: {
      eventType: 'digest.daily',
      category: 'digests',
      severity: 'warning',
      sourceId: null,
      boardId: null,
      workflowId: null,
      agentId: null,
      actorId: null,
      tags: [],
    },
    refs: {
      threadId: null,
      issueId: null,
      boardId: null,
      workflowId: null,
      workflowRunId: null,
      sourceId: null,
      approvalId: null,
    },
    actorId: null,
    actorKind: 'system',
    actorLabel: 'Daily digest',
    occurredAt: '2026-12-31T18:55:00.000Z',
    createdAt: '2026-12-31T18:55:00.000Z',
    attachments: [],
  };
}

const metrics = {
  type: 'metrics' as const,
  items: [
    { label: 'Open issues', value: '2' },
    { label: 'Pending approvals', value: '0' },
    { label: 'Failed runs (24h)', value: '2' },
    { label: 'Completed (24h)', value: '5' },
  ],
};

describe('buildDigestView', () => {
  test('uses explicit field section titles and metric totals', () => {
    const view = buildDigestView(
      makeDigest([
        { type: 'status', label: '2 need attention', tone: 'warning' },
        metrics,
        {
          type: 'fields',
          title: 'Completed (24h)',
          fields: [{ label: 'Issue closed', value: 'issue.closed · System' }],
        },
      ]),
    );
    expect(view.status).toEqual({ label: '2 need attention', tone: 'warning' });
    expect(view.metrics).toHaveLength(4);
    expect(view.sections).toEqual([
      {
        kind: 'completed',
        title: 'Completed (24h)',
        fields: [{ label: 'Issue closed', value: 'issue.closed · System' }],
        total: 5,
      },
    ]);
  });

  test('infers sections for older digest entries without titles', () => {
    const view = buildDigestView(
      makeDigest([
        metrics,
        {
          type: 'fields',
          fields: [{ label: 'Fix login', value: 'qa · 3', href: '/o/org/board/board-1' }],
        },
        {
          type: 'fields',
          fields: [
            { label: 'Factory Build · failed', value: 'workflow.run_settled · System' },
            { label: 'Issue execution failed', value: 'issue.execution_settled · agent-1' },
          ],
        },
        {
          type: 'fields',
          fields: [
            { label: 'Factory QA · completed', value: 'workflow.run_settled · System' },
            { label: 'Approval approved', value: 'approval.decided · web' },
          ],
        },
      ]),
    );
    expect(view.sections.map((section) => section.title)).toEqual([
      'Open issues',
      'Failed runs (24h)',
      'Completed (24h)',
    ]);
    expect(view.sections.map((section) => section.kind)).toEqual(['issues', 'failed', 'completed']);
    expect(view.sections[0]?.total).toBe(2);
    expect(view.sections[1]?.total).toBe(2);
  });

  test('treats a decided approval in a legacy digest as completed work', () => {
    const view = buildDigestView(
      makeDigest([
        metrics,
        {
          type: 'fields',
          fields: [
            {
              label: 'Approval approved: Agent Genie requests a change',
              value: 'approval.decided · web',
            },
          ],
        },
      ]),
    );
    expect(view.sections[0]?.kind).toBe('completed');
    expect(view.sections[0]?.title).toBe('Completed (24h)');
  });
});
