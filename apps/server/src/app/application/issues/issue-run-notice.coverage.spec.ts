import { describe, expect, test } from 'bun:test';
import { harness, ORG, RUN, retryRule, settleRule } from './issue-run-notice.fixture.ts';

describe('IssueRunNoticeUseCase settle coverage', () => {
  test('a manual board with an assign-only retry rule still uses the hand-move wording', async () => {
    const h = harness({
      outcome: 'completed',
      rules: [retryRule({ outcomes: ['completed'], statusKey: 'doing' })],
    });
    await h.notice.handle(ORG, h.event);
    expect(h.comments.rows).toHaveLength(1);
    const body = h.comments.rows[0]?.body ?? '';
    expect(body).toContain('This board moves cards by hand');
    expect(body).not.toContain('a settle rule covers this outcome');
  });

  test('a manual board posts a failed run with its message and the hand-move sentence', async () => {
    const h = harness({ outcome: 'failed', message: 'tests failed' });
    await h.notice.handle(ORG, h.event);
    expect(h.comments.rows).toHaveLength(1);
    const body = h.comments.rows[0]?.body ?? '';
    expect(body.startsWith(`Host notice: Run ${RUN} failed`)).toBe(true);
    expect(body).toContain('tests failed');
    expect(body).toContain('this board moves cards by hand');
    expect(body).toContain('move the card');
    expect(body).toContain('issue_dispatch action "nudge"');
    expect(body).not.toContain('a settle rule covers this outcome');
    expect(body).not.toContain('conditions and guards');
    expect(body).not.toContain('no enabled run_settled rule');
  });

  test('a manual board posts a budget-exhausted run with its closing report', async () => {
    const h = harness({ outcome: 'budget-exhausted', message: 'budget exceeded' });
    await h.notice.handle(ORG, { ...h.event, report: '  the closing report  ' });
    expect(h.comments.rows).toHaveLength(1);
    const body = h.comments.rows[0]?.body ?? '';
    expect(body).toContain('Closing report');
    expect(body).toContain('the closing report');
    expect(body).toContain('this board moves cards by hand');
    expect(body).not.toContain('a settle rule covers this outcome');
  });

  test('a flow board with only an assign-only retry rule for failed posts no notice', async () => {
    const h = harness({
      outcome: 'failed',
      rules: [
        settleRule({ outcomes: ['completed'], statusKey: 'doing' }),
        retryRule({ outcomes: ['failed'], statusKey: 'doing' }),
      ],
    });
    await h.notice.handle(ORG, h.event);
    expect(h.comments.rows).toHaveLength(0);
    expect(h.notifications.calls).toHaveLength(0);
  });

  test('a settle rule whose target column was removed posts a dead-ref notice naming the key', async () => {
    const h = harness({
      outcome: 'failed',
      rules: [settleRule({ outcomes: ['failed'], statusKey: 'doing', targetStatusKey: 'gone' })],
    });
    await h.notice.handle(ORG, h.event);
    expect(h.comments.rows).toHaveLength(1);
    const body = h.comments.rows[0]?.body ?? '';
    expect(body).toContain('failed in doing');
    expect(body).toContain('gone');
    expect(body).toContain('dead-ref');
    expect(body).toContain('the card stays in place');
    expect(body).not.toContain('a settle rule covers this outcome');
    expect(h.notifications.calls[0]?.title).not.toContain('Run failed');
    expect(h.notifications.calls[0]?.title).toContain('missing column');
  });
});
