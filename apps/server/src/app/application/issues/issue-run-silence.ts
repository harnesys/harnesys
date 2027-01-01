import type { SessionEvent } from 'harnesys';

const ISSUE_MUTATION_TOOLS = new Set([
  'issue_comment',
  'issue_verdict',
  'issue_move',
  'issue_update',
  'issue_assign',
  'issue_archive',
  'issue_dependency',
  'issue_attachment_add',
]);
const ISSUE_HANDOFF_TOOLS = new Set(['issue_nudge', 'issue_redispatch', 'issue_escalate']);
const UNIFIED_ISSUE_MUTATION_ACTIONS = new Set([
  'comment',
  'verdict',
  'move',
  'update',
  'assign',
  'archive',
  'unarchive',
  'dependency_add',
  'dependency_remove',
  'attachment_add',
]);
const UNIFIED_ISSUE_HANDOFF_ACTIONS = new Set(['nudge', 'redispatch', 'escalate']);
const TOOL_BATCH_KEYS = ['comments', 'moves', 'updates', 'links', 'attachments'];

export function hasIssueHandoff(
  events: readonly SessionEvent[],
  issueId: string,
  startedAt: string,
): boolean {
  return events.some(
    (event) => isIssueMutationTool(event, issueId) || isIssueHandoffTool(event, issueId, startedAt),
  );
}

function isIssueMutationTool(event: SessionEvent, issueId: string): boolean {
  if (event.type !== 'tool' || event.phase !== 'completed') {
    return false;
  }
  if (!isRecord(event.input)) {
    return false;
  }
  const unifiedAction = unifiedIssueAction(event);
  const isMutation =
    ISSUE_MUTATION_TOOLS.has(event.name) ||
    (unifiedAction !== undefined && UNIFIED_ISSUE_MUTATION_ACTIONS.has(unifiedAction));
  if (!isMutation) {
    return false;
  }
  if (isErrorOutput(event.output)) {
    return false;
  }
  if ((event.name === 'issue_move' || unifiedAction === 'move') && event.input.preview === true) {
    return false;
  }
  return toolTargetsIssue(event.input, issueId);
}

function unifiedIssueAction(event: SessionEvent): string | undefined {
  if (event.type !== 'tool' || event.name !== 'issue' || !isRecord(event.input)) {
    return undefined;
  }
  return typeof event.input.action === 'string' ? event.input.action : undefined;
}

function isErrorOutput(output: unknown): boolean {
  const record = outputRecord(output);
  return record !== null && typeof record.error === 'string';
}

function outputRecord(output: unknown): Record<string, unknown> | null {
  if (isRecord(output)) {
    return output;
  }
  if (typeof output !== 'string') {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(output);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function isIssueHandoffTool(event: SessionEvent, issueId: string, startedAt: string): boolean {
  if (event.type !== 'tool' || event.phase !== 'completed' || !isRecord(event.input)) {
    return false;
  }
  const unifiedAction = unifiedIssueAction(event);
  if (!ISSUE_HANDOFF_TOOLS.has(event.name) && !isUnifiedHandoffAction(unifiedAction)) {
    return false;
  }
  if (!toolTargetsIssue(event.input, issueId)) {
    return false;
  }
  const kind = handoffKindOf(event.name, unifiedAction);
  switch (kind) {
    case 'nudge':
      return nudgeFired(event.output, issueId);
    case 'redispatch':
      return redispatchFired(event.output, issueId, startedAt);
    case 'escalate':
      return escalationFired(event.input, event.output);
    default:
      return false;
  }
}

function isUnifiedHandoffAction(action: string | undefined): boolean {
  return action !== undefined && UNIFIED_ISSUE_HANDOFF_ACTIONS.has(action);
}

function handoffKindOf(
  eventName: string,
  unifiedAction: string | undefined,
): 'nudge' | 'redispatch' | 'escalate' | undefined {
  if (eventName === 'issue_nudge' || unifiedAction === 'nudge') {
    return 'nudge';
  }
  if (eventName === 'issue_redispatch' || unifiedAction === 'redispatch') {
    return 'redispatch';
  }
  if (eventName === 'issue_escalate' || unifiedAction === 'escalate') {
    return 'escalate';
  }
  return undefined;
}

function toolTargetsIssue(input: Record<string, unknown>, issueId: string): boolean {
  if (input.issueId === issueId) {
    return true;
  }
  if (Array.isArray(input.issueIds) && input.issueIds.includes(issueId)) {
    return true;
  }
  for (const key of TOOL_BATCH_KEYS) {
    const batch = input[key];
    if (
      Array.isArray(batch) &&
      batch.some((entry) => isRecord(entry) && entry.issueId === issueId)
    ) {
      return true;
    }
  }
  return false;
}

function nudgeFired(output: unknown, issueId: string): boolean {
  const record = outputRecord(output);
  if (record === null) {
    return false;
  }
  if (record.outcome === 'fired' && outputIssueId(record) === issueId) {
    return true;
  }
  return (
    Array.isArray(record.results) &&
    record.results.some(
      (entry) => isRecord(entry) && entry.outcome === 'fired' && outputIssueId(entry) === issueId,
    )
  );
}

function outputIssueId(output: Record<string, unknown>): string | null {
  return isRecord(output.issue) && typeof output.issue.id === 'string' ? output.issue.id : null;
}

function redispatchFired(output: unknown, issueId: string, startedAt: string): boolean {
  const record = outputRecord(output);
  if (record === null || outputIssueId(record) !== issueId) {
    return false;
  }
  if (record.outcome !== 'fired' && record.outcome !== 'queued') {
    return false;
  }
  const issue = isRecord(record.issue) ? record.issue : null;
  return issue !== null && typeof issue.updatedAt === 'string' && issue.updatedAt >= startedAt;
}

function escalationFired(input: Record<string, unknown>, output: unknown): boolean {
  if (input.confirm !== true && input.fire !== true) {
    return false;
  }
  const record = outputRecord(output);
  return record !== null && record.fired === true;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
