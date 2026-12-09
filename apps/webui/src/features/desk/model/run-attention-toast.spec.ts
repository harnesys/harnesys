import { describe, expect, test } from 'bun:test';
import type { EventsWatchApprovalRecord } from '@harnesys/studio-shared';
import { approvalToastThreadId } from './run-attention-toast.ts';

function approval(over: Partial<EventsWatchApprovalRecord>): EventsWatchApprovalRecord {
  return {
    id: 'approval-1',
    runId: 'run-1',
    agentId: 'agent-1',
    threadId: 'thread-1',
    interruptId: 'interrupt-1',
    kind: 'tool',
    question: 'Run the command?',
    options: ['approve', 'deny'],
    context: { source: 'permission' },
    status: 'pending',
    targetActorId: null,
    decidedBy: null,
    decidedByActorId: null,
    decidedAt: null,
    decisionSeq: 0,
    createdAt: '2026-12-09T12:00:00.000Z',
    ...over,
  };
}

describe('approval toast surface', () => {
  test('an agent_change approval opens its thread, where the decision card lives', () => {
    expect(approvalToastThreadId(approval({ kind: 'agent_change' }))).toBe('thread-1');
  });

  test('a run-scoped approval stays a thread-surface toast', () => {
    expect(approvalToastThreadId(approval({ kind: 'tool' }))).toBe('thread-1');
    expect(approvalToastThreadId(approval({ kind: 'question' }))).toBe('thread-1');
  });

  test('a threadless approval opens the approval itself', () => {
    expect(approvalToastThreadId(approval({ kind: 'spend', threadId: null }))).toBeNull();
  });
});
