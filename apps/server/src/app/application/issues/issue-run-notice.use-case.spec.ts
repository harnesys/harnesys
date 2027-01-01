import { describe, expect, test } from 'bun:test';
import { NullActorLogger } from '../actors/actor-directory.fixture.ts';
import { IssueExecutionSettledCoordinator } from './issue-execution-settled.coordinator.ts';
import {
  harness,
  ISSUE,
  MOVED_AT,
  ORG,
  RecordingIssueEvents,
  RUN,
  SETTLED_AT,
  STARTED_AT,
  settleRule,
} from './issue-run-notice.fixture.ts';

describe('IssueRunNoticeUseCase', () => {
  test('notices a failed run on a started card with a comment and inbox notifications', async () => {
    const h = harness({
      outcome: 'failed',
      message: 'tests failed',
      code: 'loop_exceeded',
      rules: [settleRule({ outcomes: ['completed'], statusKey: 'doing' })],
    });
    await h.notice.handle(ORG, h.event);
    expect(h.comments.rows).toHaveLength(1);
    expect(h.comments.rows[0]?.body.startsWith(`Host notice: Run ${RUN} failed`)).toBe(true);
    expect(h.notifications.calls.length).toBeGreaterThan(0);
    expect(h.notifications.calls[0]?.kind).toBe('agent');
    expect(h.notifications.calls[0]?.sourceKind).toBe('issue');
    expect(h.notifications.calls[0]?.dedupeKey).toBe(
      `issue-run-outcome:failed:${RUN}:actor-user-1`,
    );
    expect(h.issueEvents.events).toContainEqual(
      expect.objectContaining({ type: 'issue', change: 'comment' }),
    );
    expect((await h.issues.findById(ORG, ISSUE))?.updatedAt).toBe(
      h.comments.rows[0]?.createdAt ?? '',
    );
  });

  test('a duplicate settle event adds no second comment or notification', async () => {
    const h = harness({
      outcome: 'failed',
      rules: [settleRule({ outcomes: ['completed'], statusKey: 'doing' })],
    });
    await h.notice.handle(ORG, h.event);
    const notifications = h.notifications.calls.length;
    await h.notice.handle(ORG, h.event);
    expect(h.comments.rows).toHaveLength(1);
    expect(h.notifications.calls).toHaveLength(notifications);
  });

  test('a cancelled run leaves a comment but no inbox notification', async () => {
    const h = harness({
      outcome: 'cancelled',
      rules: [settleRule({ outcomes: ['completed'], statusKey: 'doing' })],
    });
    await h.notice.handle(ORG, h.event);
    expect(h.comments.rows).toHaveLength(1);
    expect(h.comments.rows[0]?.body).toContain('was cancelled');
    expect(h.notifications.calls).toHaveLength(0);
  });

  test('a completed run with an issue tool call is not silent and gets no notice', async () => {
    const h = harness({
      outcome: 'completed',
      rules: [settleRule({ outcomes: ['completed'] })],
      runEvents: [
        { type: 'run.started', attempt: 1, runId: RUN, seq: 1 },
        {
          type: 'tool',
          phase: 'completed',
          toolCallId: 'tool-1',
          name: 'issue_comment',
          input: { issueId: ISSUE, body: 'done' },
          runId: RUN,
          seq: 2,
        },
        { type: 'run.completed', runId: RUN, seq: 3 },
      ],
    });
    await h.notice.handle(ORG, h.event);
    expect(h.comments.rows).toHaveLength(0);
    expect(h.notifications.calls).toHaveLength(0);
  });

  test('a silent completed run gets a comment and notification', async () => {
    const h = harness({ outcome: 'completed' });
    await h.notice.handle(ORG, h.event);
    expect(h.comments.rows).toHaveLength(1);
    expect(h.notifications.calls.length).toBeGreaterThan(0);
  });

  test('unreadable run events suppress the silent completion notice', async () => {
    const h = harness({
      outcome: 'completed',
      rules: [settleRule({ outcomes: ['completed'] })],
      runEvents: null,
    });
    await h.notice.handle(ORG, h.event);
    expect(h.comments.rows).toHaveLength(0);
    expect(h.notifications.calls).toHaveLength(0);
  });

  test('a run_settled rule moving the card out of started wins over the notice', async () => {
    const h = harness({ outcome: 'completed', statusEnteredAt: MOVED_AT });
    const rules = {
      handle: async () => {
        await h.issues.update(ORG, ISSUE, { statusKey: 'done', updatedAt: SETTLED_AT });
      },
    } as never;
    const coordinator = new IssueExecutionSettledCoordinator(
      new RecordingIssueEvents(),
      rules,
      h.notice,
      new NullActorLogger(),
    );
    await coordinator.handle(ORG, h.event);
    expect(h.comments.rows).toHaveLength(0);
    expect(h.notifications.calls).toHaveLength(0);
  });

  test('a self-handoff that moved the card before the settle posts no notice', async () => {
    const h = harness({
      outcome: 'completed',
      statusKey: 'review',
      statusEnteredAt: STARTED_AT,
      assigneeAgentId: 'agent-1',
      assigneeActorId: 'actor-agent-1',
    });
    await h.notice.handle(ORG, h.event);
    expect(h.comments.rows).toHaveLength(0);
    expect(h.notifications.calls).toHaveLength(0);
  });

  test('a card without statusEnteredAt gets no moved-card notice', async () => {
    const h = harness({
      outcome: 'completed',
      statusKey: 'review',
      statusEnteredAt: null,
      assigneeAgentId: 'agent-1',
      assigneeActorId: 'actor-agent-1',
    });
    await h.notice.handle(ORG, h.event);
    expect(h.comments.rows).toHaveLength(0);
    expect(h.notifications.calls).toHaveLength(0);
  });

  test('a card that entered its column after the settle with no active run gets the notice', async () => {
    const h = harness({
      outcome: 'completed',
      statusKey: 'review',
      statusEnteredAt: MOVED_AT,
      assigneeAgentId: 'agent-1',
      assigneeActorId: 'actor-agent-1',
    });
    await h.notice.handle(ORG, h.event);
    expect(h.comments.rows).toHaveLength(1);
    expect(h.comments.rows[0]?.body).toContain('the card is now in review');
    expect(h.notifications.calls.length).toBeGreaterThan(0);
  });

  test('a failed settle on a card an edge moved to an agent column posts the moved notice', async () => {
    const h = harness({
      outcome: 'failed',
      statusKey: 'review',
      statusEnteredAt: MOVED_AT,
      assigneeAgentId: 'agent-1',
      assigneeActorId: 'actor-agent-1',
    });
    await h.notice.handle(ORG, h.event);
    expect(h.comments.rows).toHaveLength(1);
    expect(h.comments.rows[0]?.body).toContain('the card is now in review');
    expect(h.comments.rows[0]?.body).not.toContain('The card stays in place');
    expect(h.notifications.calls.length).toBeGreaterThan(0);
  });

  test('a failed settle with the card still in its column posts the notice', async () => {
    const h = harness({
      outcome: 'failed',
      message: 'tests failed',
      rules: [settleRule({ outcomes: ['completed'], statusKey: 'doing' })],
    });
    await h.notice.handle(ORG, h.event);
    expect(h.comments.rows[0]?.body).toContain('The card stays in place');
    expect(h.notifications.calls.length).toBeGreaterThan(0);
  });

  test('a moved card without an assigned executor gets an actionable notice', async () => {
    const h = harness({
      outcome: 'completed',
      statusKey: 'review',
      statusEnteredAt: MOVED_AT,
      assigneeActorId: null,
    });
    await h.notice.handle(ORG, h.event);
    expect(h.comments.rows).toHaveLength(1);
    expect(h.comments.rows[0]?.body).toContain('the card is now in review');
    expect(h.comments.rows[0]?.body).toContain('no executor is assigned there');
    expect(h.comments.rows[0]?.body).toContain('status_entered assign rule');
  });

  test('a moved card with an agent assignee and no active run names the likely causes', async () => {
    const h = harness({
      outcome: 'completed',
      statusKey: 'review',
      statusEnteredAt: MOVED_AT,
      assigneeAgentId: 'agent-1',
      assigneeActorId: 'actor-agent-1',
    });
    await h.notice.handle(ORG, h.event);
    expect(h.comments.rows).toHaveLength(1);
    expect(h.comments.rows[0]?.body).toContain('the card is now in review');
    expect(h.comments.rows[0]?.body).toContain('no run is active there');
    expect(h.comments.rows[0]?.body).toContain('run cap');
    expect(h.comments.rows[0]?.body).toContain('issue_dispatch action "redispatch"');
    expect(h.comments.rows[0]?.body).toContain('maxRunsPerStatus');
    expect(h.comments.rows[0]?.body).toContain('open blockers');
    expect(h.comments.rows[0]?.body).toContain('issue_dispatch action "nudge"');
  });

  test('a moved card with a dispatched run gets no notice', async () => {
    const h = harness({
      outcome: 'completed',
      statusKey: 'review',
      statusEnteredAt: MOVED_AT,
      assigneeAgentId: 'agent-1',
      assigneeActorId: 'actor-agent-1',
      activeRun: true,
    });
    await h.notice.handle(ORG, h.event);
    expect(h.comments.rows).toHaveLength(0);
    expect(h.notifications.calls).toHaveLength(0);
  });

  test('a moved card with a human assignee stays silent', async () => {
    const h = harness({ outcome: 'completed', statusKey: 'review', statusEnteredAt: MOVED_AT });
    await h.notice.handle(ORG, h.event);
    expect(h.comments.rows).toHaveLength(0);
  });

  test('a manual board posts the stalled notice for a settled failed run', async () => {
    const h = harness({
      outcome: 'failed',
      assigneeAgentId: 'agent-1',
      assigneeActorId: 'actor-agent-1',
    });
    await h.notice.handle(ORG, h.event);
    expect(h.comments.rows).toHaveLength(1);
    const body = h.comments.rows[0]?.body ?? '';
    expect(body).toContain('failed while the issue waited for hand-off');
    expect(body).toContain('this board moves cards by hand');
    expect(body).not.toContain('no enabled run_settled rule');
    expect(h.notifications.calls.length).toBeGreaterThan(0);
  });

  test('an uncovered failed outcome names the column and the missing rule without a manual move', async () => {
    const h = harness({
      outcome: 'failed',
      rules: [settleRule({ outcomes: ['completed'], statusKey: 'doing' })],
    });
    await h.notice.handle(ORG, h.event);
    await h.notice.handle(ORG, h.event);
    expect(h.comments.rows).toHaveLength(1);
    const body = h.comments.rows[0]?.body ?? '';
    expect(body).toContain('failed in doing');
    expect(body).toContain('no enabled run_settled rule covers that outcome');
    expect(body).toContain('issue_board_rules action "rule_save"');
    expect(body).toContain('missing-outcome');
    expect(body).toContain('dead-end');
    expect(body).toContain('missing-executor');
    expect(body).toContain('issue action "get" names the reason');
    expect(body).not.toContain('then reports missing-outcome');
    expect(body).not.toContain('manual');
    expect(body).not.toContain('issue_dispatch action "nudge"');
    expect(h.notifications.calls[0]?.title).toBe(
      'No settle rule for failed in doing: Fix dispatch',
    );
  });

  test('a covering edge keeps the cause-based text', async () => {
    const h = harness({
      outcome: 'failed',
      rules: [settleRule({ outcomes: ['failed'], statusKey: 'doing' })],
    });
    await h.notice.handle(ORG, h.event);
    const body = h.comments.rows[0]?.body ?? '';
    expect(body).toContain('failed while the issue waited for hand-off');
    expect(body).toContain('a settle rule covers this outcome');
    expect(body).toContain('issue_dispatch action "nudge"');
    expect(body).not.toContain('moves cards by hand');
    expect(body).not.toContain('no enabled run_settled rule');
  });

  test('an uncovered completed run posts even when the run would be judged silent', async () => {
    const h = harness({
      outcome: 'completed',
      rules: [settleRule({ outcomes: ['failed'], statusKey: 'doing' })],
    });
    await h.notice.handle(ORG, h.event);
    expect(h.comments.rows).toHaveLength(1);
    expect(h.comments.rows[0]?.body).toContain('completed in doing');
    expect(h.comments.rows[0]?.body).toContain('no enabled run_settled rule');
    expect(h.notifications.calls.length).toBeGreaterThan(0);
  });

  test('a global edge covers every column', async () => {
    const h = harness({ outcome: 'failed', rules: [settleRule({ outcomes: ['failed'] })] });
    await h.notice.handle(ORG, h.event);
    const body = h.comments.rows[0]?.body ?? '';
    expect(body).toContain('failed while the issue waited for hand-off');
    expect(body).not.toContain('no enabled run_settled rule');
  });

  test('a verdict-only edge does not cover a run without a recorded verdict', async () => {
    const rules = [
      settleRule({ outcomes: ['failed'], statusKey: 'doing', verdicts: ['approved'] }),
    ];
    const missing = harness({ outcome: 'failed', rules });
    await missing.notice.handle(ORG, missing.event);
    expect(missing.comments.rows[0]?.body).toContain('no enabled run_settled rule');

    const recorded = harness({ outcome: 'failed', rules, verdict: 'approved' });
    await recorded.notice.handle(ORG, recorded.event);
    expect(recorded.comments.rows[0]?.body).toContain('failed while the issue waited for hand-off');
  });

  test('a moved card posts the moved-card notice, not the uncovered one', async () => {
    const h = harness({
      outcome: 'failed',
      statusKey: 'review',
      statusEnteredAt: MOVED_AT,
      assigneeAgentId: 'agent-1',
      assigneeActorId: 'actor-agent-1',
      rules: [settleRule({ outcomes: ['failed'], statusKey: 'doing' })],
    });
    await h.notice.handle(ORG, h.event);
    const body = h.comments.rows[0]?.body ?? '';
    expect(body).toContain('the card is now in review');
    expect(body).not.toContain('no enabled run_settled rule');
  });
});
