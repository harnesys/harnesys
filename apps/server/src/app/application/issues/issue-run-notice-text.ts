import type { IssueRunOutcome, IssueRunOutcomeKind } from './issue-run-outcome.ts';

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

export function uncoveredOutcomeText(outcome: IssueRunOutcome, statusKey: string): string {
  const reason = issueReasonCode(outcome.kind);
  return (
    `${outcomePhrase(outcome)} in ${statusKey}, and no enabled run_settled rule covers that ` +
    `outcome there. The card stays in place. Add a run_settled rule for ${statusKey} with ` +
    `outcome ${outcome.kind} (board_rule_save), or one without a statusKey to cover every ` +
    'column; board_flow_get then reports missing-outcome' +
    `${reason === null ? '' : ` and issue_get reports ${reason}`}.`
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

export function uncoveredOutcomeTitle(
  issueTitle: string,
  outcome: IssueRunOutcome,
  statusKey: string,
): string {
  return `No settle rule for ${outcome.kind} in ${statusKey}: ${issueTitle}`;
}

function issueReasonCode(kind: IssueRunOutcomeKind): string | null {
  switch (kind) {
    case 'completed':
      return 'completed-awaiting-transition';
    case 'failed':
    case 'budget-exhausted':
      return 'failed-no-rule';
    case 'cancelled':
      return null;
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
          `${report}\n\nThe card stays in place; a settle rule covers this outcome but did ` +
          'not move the card. Raise the agent budget (agents_update) and re-fire with ' +
          'issue_nudge. A manual move is a last resort for a human.'
        );
      }
      return (
        `ended on budget exhaustion while the issue waited for hand-off: ` +
        `${outcome.message ?? 'the budget ran out'}. The card stays in place; a settle rule ` +
        'covers this outcome but did not move the card. Raise the agent budget (agents_update) ' +
        'and re-fire with issue_nudge. A manual move is a last resort for a human.'
      );
    }
    case 'failed': {
      const report = outcome.report?.trim();
      if (report) {
        return (
          'failed while the issue waited for hand-off. Closing report:\n\n' +
          `${report}\n\nThe card stays in place; a settle rule covers this outcome but did ` +
          'not move the card. Fix the failure and re-fire with issue_nudge. A manual move is ' +
          'a last resort for a human.'
        );
      }
      return (
        `failed while the issue waited for hand-off: ${outcome.message ?? 'the run failed'}. ` +
        'The card stays in place; a settle rule covers this outcome but did not move the ' +
        'card. Fix the failure and re-fire with issue_nudge. A manual move is a last resort ' +
        'for a human.'
      );
    }
    case 'cancelled':
      return (
        'was cancelled while the issue waited for hand-off. The card stays in place; a settle ' +
        'rule covers this outcome but did not move the card. Re-fire with issue_nudge. A ' +
        'manual move is a last resort for a human.'
      );
    case 'completed':
      return (
        'completed without a hand-off: no comment or board change followed the run. The card ' +
        'stays in place; a settle rule covers this outcome but did not move the card. Check ' +
        "the rule's conditions and guards, then re-fire with issue_nudge. A manual move is a " +
        'last resort for a human.'
      );
  }
}

export function settledNoticeText(outcome: IssueRunOutcome, covered: boolean): string {
  return covered ? runOutcomeNoticeText(outcome) : manualSilentCompletionText();
}

function manualSilentCompletionText(): string {
  return (
    'completed without a hand-off: no comment or board change followed the run. The card ' +
    'stays in place. This board moves cards by hand, so no settle rule is missing: review the ' +
    'run and move the card, or re-fire with issue_nudge for another pass.'
  );
}
