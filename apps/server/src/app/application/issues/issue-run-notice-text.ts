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
    `active there. Call issue action "get" to name the cause: a run cap lifts with issue_dispatch action "redispatch" ` +
    `(once) or a higher maxRunsPerStatus; open blockers clear only when their dependencies ` +
    `close; a missing or unresolved executor needs an assigned agent or a status_entered ` +
    `assign rule; a same-assignee no-op lifts with issue_dispatch action "redispatch". Call issue_dispatch action "nudge" to ` +
    `retry only when none of these causes applies.`
  );
}

export function movedCardWithoutExecutorText(outcome: IssueRunOutcome, statusKey: string): string {
  return (
    `${outcomePhrase(outcome)} and the card is now in ${statusKey}, but no executor is ` +
    `assigned there: an unassign edge or a move out of an assigned column leaves the card ` +
    `without an executor. Assign an agent or add a status_entered assign rule for ` +
    `${statusKey}; once an executor resolves, re-fire with issue_dispatch action "nudge" to start the run.`
  );
}

export function uncoveredOutcomeText(outcome: IssueRunOutcome, statusKey: string): string {
  return (
    `${outcomePhrase(outcome)} in ${statusKey}, and no enabled run_settled rule covers that ` +
    `outcome there. The card stays in place. Add a run_settled rule pinned to ${statusKey} ` +
    `with a set_status action for outcome ${outcome.kind} (issue_board_rules action "rule_save"); a global rule ` +
    'also works but issue_board action "flow_get" reports it as global-edge. The audit names the gap as ' +
    'missing-outcome, dead-end or missing-executor depending on the column, and stays clean ' +
    'when the only edge for that outcome is verdict-filtered: such an edge covers only a run ' +
    'that recorded one of its verdicts. issue action "get" names the reason (a run cap, an open ' +
    'blocker or a guard can outrank the rule reason).'
  );
}

export function deadRefOutcomeText(
  outcome: IssueRunOutcome,
  statusKey: string,
  missingStatusKeys: readonly string[],
): string {
  const verb = missingStatusKeys.length === 1 ? 'no longer exists' : 'no longer exist';
  return (
    `${outcomePhrase(outcome)} in ${statusKey}, and the matching settle rule targets ` +
    `${missingStatusKeys.join(', ')}, which ${verb} on the board, so the engine skips it as ` +
    'dead-ref. Re-add the column or point the rule at an existing one; the card stays in place.'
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

export function deadRefOutcomeTitle(
  issueTitle: string,
  outcome: IssueRunOutcome,
  statusKey: string,
): string {
  return `Settle rule for ${outcome.kind} in ${statusKey} targets a missing column: ${issueTitle}`;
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

const BLOCKED_CAUSE =
  'The card stays in place; a settle rule covers this outcome but did not move the card. ' +
  "Check the rule's conditions and guards";

const MANUAL_CAUSE =
  'The card stays in place; this board moves cards by hand, so review the run and move the ' +
  'card, or re-fire with issue_dispatch action "nudge".';

interface OutcomeNoticeParts {
  lead: string;
  remedy: string;
}

function outcomeNoticeParts(outcome: IssueRunOutcome): OutcomeNoticeParts {
  const report = outcome.report?.trim();
  switch (outcome.kind) {
    case 'budget-exhausted':
      return {
        lead: report
          ? `ended on budget exhaustion while the issue waited for hand-off. Closing report:\n\n${report}\n\n`
          : 'ended on budget exhaustion while the issue waited for hand-off: ' +
            `${outcome.message ?? 'the budget ran out'}. `,
        remedy:
          'raise the agent budget (agent_change_set changes.budget) and re-fire with issue_dispatch action "nudge". A manual move ' +
          'is a last resort for a human.',
      };
    case 'failed':
      return {
        lead: report
          ? `failed while the issue waited for hand-off. Closing report:\n\n${report}\n\n`
          : `failed while the issue waited for hand-off: ${outcome.message ?? 'the run failed'}. `,
        remedy:
          'fix the failure and re-fire with issue_dispatch action "nudge". A manual move is a last resort for a ' +
          'human.',
      };
    case 'cancelled':
      return {
        lead: 'was cancelled while the issue waited for hand-off. ',
        remedy:
          're-fire with issue_dispatch action "nudge". A manual move is a last resort for a human.',
      };
    case 'completed':
      return {
        lead: 'completed without a hand-off: no comment or board change followed the run. ',
        remedy:
          're-fire with issue_dispatch action "nudge". A manual move is a last resort for a human.',
      };
  }
}

function outcomeNoticeBody(outcome: IssueRunOutcome, cause: string): string {
  return `${outcomeNoticeParts(outcome).lead}${cause}`;
}

function blockedCause(outcome: IssueRunOutcome): string {
  return `${BLOCKED_CAUSE}, then ${outcomeNoticeParts(outcome).remedy}`;
}

export function settledNoticeText(
  outcome: IssueRunOutcome,
  kind: 'blocked' | 'manual-silent' | 'manual-stalled',
): string {
  switch (kind) {
    case 'blocked':
      return outcomeNoticeBody(outcome, blockedCause(outcome));
    case 'manual-stalled':
      return outcomeNoticeBody(outcome, MANUAL_CAUSE);
    case 'manual-silent':
      return manualSilentCompletionText();
  }
}

function manualSilentCompletionText(): string {
  return (
    'completed without a hand-off: no comment or board change followed the run. The card ' +
    'stays in place. This board moves cards by hand, so no settle rule is missing: review the ' +
    'run and move the card, or re-fire with issue_dispatch action "nudge" for another pass.'
  );
}
