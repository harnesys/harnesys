import type { IssueRunOutcome } from './issue-run-outcome.ts';

const HOST_NOTICE_PREFIX = 'Host notice:';

export function hostNoticeBody(runId: string, text: string): string {
  return `${HOST_NOTICE_PREFIX} Run ${runId} ${text}`;
}

export function isHostNoticeFor(body: string, runId: string): boolean {
  return body.startsWith(`${HOST_NOTICE_PREFIX} Run ${runId}`);
}

export function movedCardWithoutRunText(outcome: IssueRunOutcome, statusKey: string): string {
  return (
    `${outcomePhrase(outcome)} and the card is now in ${statusKey}, but no run is ` +
    `active there. Call issue_get to name the cause: a run cap lifts with issue_redispatch ` +
    `(once) or a higher maxRunsPerStatus; open blockers clear only when their dependencies ` +
    `close; a missing or unresolved executor needs an assigned agent or a status_entered ` +
    `assign rule; a same-assignee no-op lifts with issue_redispatch. Call issue_nudge to ` +
    `retry only when none of these causes applies.`
  );
}

export function movedCardWithoutExecutorText(outcome: IssueRunOutcome, statusKey: string): string {
  return (
    `${outcomePhrase(outcome)} and the card is now in ${statusKey}, but no executor is ` +
    `assigned there: an unassign edge or a move out of an assigned column leaves the card ` +
    `without an executor. Assign an agent or add a status_entered assign rule for ` +
    `${statusKey}; once an executor resolves, re-fire with issue_nudge to start the run.`
  );
}

export function notificationTitle(issueTitle: string, outcome: IssueRunOutcome): string {
  switch (outcome.kind) {
    case 'budget-exhausted':
      return `Run out of budget: ${issueTitle}`;
    case 'failed':
      return `Run failed: ${issueTitle}`;
    case 'cancelled':
      return `Run cancelled: ${issueTitle}`;
    case 'completed':
      return `Run completed silently: ${issueTitle}`;
  }
}

function outcomePhrase(outcome: IssueRunOutcome): string {
  switch (outcome.kind) {
    case 'budget-exhausted':
      return 'ended on budget exhaustion';
    case 'failed':
      return 'failed';
    case 'cancelled':
      return 'was cancelled';
    case 'completed':
      return 'completed';
  }
}

export function runOutcomeNoticeText(outcome: IssueRunOutcome): string {
  switch (outcome.kind) {
    case 'budget-exhausted': {
      const report = outcome.report?.trim();
      if (report) {
        return (
          'ended on budget exhaustion while the issue waited for hand-off. Closing report:\n\n' +
          `${report}\n\nThe card stays in place. Raise the agent budget (agents_update) and ` +
          're-fire with issue_nudge, or move the card manually.'
        );
      }
      return (
        `ended on budget exhaustion while the issue waited for hand-off: ` +
        `${outcome.message ?? 'the budget ran out'}. The card stays in place. Raise the agent ` +
        'budget (agents_update) and re-fire with issue_nudge, or move the card manually.'
      );
    }
    case 'failed': {
      const report = outcome.report?.trim();
      if (report) {
        return (
          'failed while the issue waited for hand-off. Closing report:\n\n' +
          `${report}\n\nThe card stays in place. Fix the failure and re-fire with issue_nudge, ` +
          'or move the card manually.'
        );
      }
      return (
        `failed while the issue waited for hand-off: ${outcome.message ?? 'the run failed'}. ` +
        'The card stays in place. Fix the failure and re-fire with issue_nudge, or move the ' +
        'card manually.'
      );
    }
    case 'cancelled':
      return (
        'was cancelled while the issue waited for hand-off. The card stays in place. Re-fire ' +
        'with issue_nudge, or move the card manually.'
      );
    case 'completed':
      return (
        'completed without a hand-off: no comment or board change followed the run. The card ' +
        'stays in place. Move it to review or done, or re-fire with issue_nudge for another pass.'
      );
  }
}
