import { threadEventText } from '@harnesys/studio-shared';
import type { RunRecord, SessionEvent } from 'harnesys';
import { SUBAGENT_THREAD_KIND, type ThreadRecord } from '../../domain/thread/thread.ts';

const REPORT_OUTPUT_MAX_CHARS = 4000;

export interface DelegationMeta {
  parentThreadId: string;
  parentAgentId: string;
  parentAgentName?: string;
  parentRunId?: string;
  agentId: string;
  agentName?: string;
  environmentJson?: string;
}

export function delegationOf(thread: ThreadRecord): DelegationMeta | null {
  if (thread.kind !== SUBAGENT_THREAD_KIND) {
    return null;
  }
  const raw = thread.metadata.delegation;
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const rec = raw as Record<string, unknown>;
  if (
    typeof rec.parentThreadId !== 'string' ||
    typeof rec.parentAgentId !== 'string' ||
    typeof rec.agentId !== 'string'
  ) {
    return null;
  }
  return {
    parentThreadId: rec.parentThreadId,
    parentAgentId: rec.parentAgentId,
    ...(typeof rec.parentAgentName === 'string' ? { parentAgentName: rec.parentAgentName } : {}),
    ...(typeof rec.parentRunId === 'string' ? { parentRunId: rec.parentRunId } : {}),
    agentId: rec.agentId,
    ...(typeof rec.agentName === 'string' ? { agentName: rec.agentName } : {}),
    ...(typeof rec.environmentJson === 'string' ? { environmentJson: rec.environmentJson } : {}),
  };
}

function clipOutput(text: string): string {
  return text.length > REPORT_OUTPUT_MAX_CHARS
    ? `${text.slice(0, REPORT_OUTPUT_MAX_CHARS)}...`
    : text;
}

function completedOutcome(events: readonly SessionEvent[]): { status: string; body: string } {
  const completed = [...events].reverse().find((event) => event.type === 'run.completed');
  const text = completed !== undefined && 'text' in completed ? (completed.text ?? '') : '';
  return { status: 'finished', body: clipOutput(text.trim()) };
}

function cancelledOutcome(events: readonly SessionEvent[]): { status: string; body: string } {
  const cancelled = [...events].reverse().find((event) => event.type === 'run.cancelled');
  const reason =
    cancelled !== undefined && 'reason' in cancelled ? (cancelled.reason ?? '') : 'cancelled';
  return { status: 'stopped', body: reason };
}

function failedOutcome(
  events: readonly SessionEvent[],
  fallbackStatus: string,
): { status: string; body: string } {
  const failed = [...events].reverse().find((event) => event.type === 'run.failed');
  if (failed === undefined || failed.type !== 'run.failed') {
    return { status: 'failed', body: `run ended with status ${fallbackStatus}` };
  }
  const closing = typeof failed.text === 'string' && failed.text.trim() ? failed.text : '';
  const failure = `\`${failed.code ?? 'run_failed'}\`: ${failed.message}`;
  return {
    status: 'failed',
    body: closing.trim() ? `${failure}\n\nClosing report:\n${clipOutput(closing.trim())}` : failure,
  };
}

export function runOutcomeOf(
  record: RunRecord,
  events: readonly SessionEvent[],
): { status: string; body: string } {
  if (record.status === 'completed') {
    return completedOutcome(events);
  }
  if (record.status === 'cancelled') {
    return cancelledOutcome(events);
  }
  return failedOutcome(events, record.status);
}

export function delegateReportTextOf(input: {
  threadId: string;
  agentId: string;
  agentName?: string;
  status: string;
  body: string;
}): string {
  return threadEventText({
    kind: 'background',
    source: input.agentName ?? input.agentId,
    code: input.threadId,
    fields: [{ label: 'Thread', value: input.threadId }],
    at: new Date().toISOString(),
    status: input.status,
    body: input.body,
    instructions: `Use \`agents_spawn\` action "history" with threadId \`${input.threadId}\` for the full transcript, or action "send" with threadId and text to continue this child thread.`,
  });
}
