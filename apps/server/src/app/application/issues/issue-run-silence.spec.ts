import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from 'harnesys';
import { hasIssueHandoff } from './issue-run-silence.ts';

const ISSUE = 'issue-1';
const STARTED_AT = '2026-01-01T00:00:00.000Z';
const AT = '2026-01-01T00:10:00.000Z';

function tool(name: string, input: unknown, output: unknown): SessionEvent {
  return { type: 'tool', phase: 'completed', toolCallId: `${name}-1`, name, input, output };
}

function run(events: SessionEvent[]): SessionEvent[] {
  return [
    { type: 'run.started', attempt: 1, runId: 'run-1', seq: 1 },
    ...events,
    { type: 'run.completed', runId: 'run-1', seq: 99 },
  ];
}

describe('hasIssueHandoff', () => {
  test('a move preview is not a handoff, a real move is', () => {
    const preview = run([
      tool('issue_move', { issueId: ISSUE, to: 'done', preview: true }, { dispatch: 'fire' }),
    ]);
    const move = run([tool('issue_move', { issueId: ISSUE, to: 'done' }, { id: ISSUE })]);
    expect(hasIssueHandoff(preview, ISSUE, STARTED_AT)).toBe(false);
    expect(hasIssueHandoff(move, ISSUE, STARTED_AT)).toBe(true);
  });

  test('a recorded verdict is a handoff, so a verdict-only run is not silent', () => {
    const verdict = run([
      tool(
        'issue_verdict',
        { issueId: ISSUE, verdict: 'approved' },
        { issueId: ISSUE, runId: 'run-1', verdict: 'approved', notePosted: false },
      ),
    ]);
    expect(hasIssueHandoff(verdict, ISSUE, STARTED_AT)).toBe(true);
  });

  test('only a mutation tool that returned an error object is not a handoff', () => {
    const verdict = run([
      tool(
        'issue_verdict',
        { issueId: ISSUE, verdict: 'approved' },
        { error: 'no active execution for issue 1 run run-1' },
      ),
    ]);
    const comment = run([
      tool('issue_comment', { issueId: ISSUE, body: 'done' }, { error: 'issue_comment failed' }),
    ]);
    expect(hasIssueHandoff(verdict, ISSUE, STARTED_AT)).toBe(false);
    expect(hasIssueHandoff(comment, ISSUE, STARTED_AT)).toBe(false);
  });

  test('a serialized error output is not a handoff, a serialized success is', () => {
    const failed = run([
      tool(
        'issue_verdict',
        { issueId: ISSUE, verdict: 'approved' },
        JSON.stringify({ error: 'no active execution for issue 1 run run-1' }, null, 2),
      ),
    ]);
    const recorded = run([
      tool(
        'issue_verdict',
        { issueId: ISSUE, verdict: 'approved' },
        JSON.stringify(
          { issueId: ISSUE, runId: 'run-1', verdict: 'approved', notePosted: false },
          null,
          2,
        ),
      ),
    ]);
    expect(hasIssueHandoff(failed, ISSUE, STARTED_AT)).toBe(false);
    expect(hasIssueHandoff(recorded, ISSUE, STARTED_AT)).toBe(true);
  });

  test('a serialized nudge output still counts only when fired', () => {
    const fired = run([
      tool(
        'issue_nudge',
        { issueId: ISSUE },
        JSON.stringify({ issue: { id: ISSUE }, outcome: 'fired', retryAt: null }, null, 2),
      ),
    ]);
    const waiting = run([
      tool(
        'issue_nudge',
        { issueId: ISSUE },
        JSON.stringify({ issue: { id: ISSUE }, outcome: 'waiting', message: 'active' }, null, 2),
      ),
    ]);
    expect(hasIssueHandoff(fired, ISSUE, STARTED_AT)).toBe(true);
    expect(hasIssueHandoff(waiting, ISSUE, STARTED_AT)).toBe(false);
  });

  test('only a fired nudge counts as a handoff', () => {
    const fired = run([
      tool(
        'issue_nudge',
        { issueId: ISSUE },
        { issue: { id: ISSUE }, outcome: 'fired', retryAt: null, message: null },
      ),
    ]);
    const waiting = run([
      tool(
        'issue_nudge',
        { issueId: ISSUE },
        { issue: { id: ISSUE }, outcome: 'waiting', retryAt: null, message: 'active' },
      ),
    ]);
    expect(hasIssueHandoff(fired, ISSUE, STARTED_AT)).toBe(true);
    expect(hasIssueHandoff(waiting, ISSUE, STARTED_AT)).toBe(false);
  });

  test('only a redispatch that fired or queued during this run counts as a handoff', () => {
    const fired = run([
      tool(
        'issue_redispatch',
        { issueId: ISSUE },
        {
          issue: { id: ISSUE, updatedAt: AT },
          outcome: 'fired',
          retryAt: null,
          message: null,
        },
      ),
    ]);
    const queued = run([
      tool(
        'issue_redispatch',
        { issueId: ISSUE },
        {
          issue: { id: ISSUE, updatedAt: AT },
          outcome: 'queued',
          retryAt: null,
          message: 'queued',
        },
      ),
    ]);
    const stale = run([
      tool(
        'issue_redispatch',
        { issueId: ISSUE },
        {
          issue: { id: ISSUE, updatedAt: '2025-12-31T00:00:00.000Z' },
          outcome: 'fired',
          retryAt: null,
          message: null,
        },
      ),
    ]);
    const waiting = run([
      tool(
        'issue_redispatch',
        { issueId: ISSUE },
        {
          issue: { id: ISSUE, updatedAt: AT },
          outcome: 'waiting',
          retryAt: null,
          message: 'pending',
        },
      ),
    ]);
    const failed = run([
      tool(
        'issue_redispatch',
        { issueId: ISSUE },
        {
          issue: { id: ISSUE, updatedAt: AT },
          outcome: 'failed',
          retryAt: null,
          message: 'launch failed',
        },
      ),
    ]);
    expect(hasIssueHandoff(fired, ISSUE, STARTED_AT)).toBe(true);
    expect(hasIssueHandoff(queued, ISSUE, STARTED_AT)).toBe(true);
    expect(hasIssueHandoff(stale, ISSUE, STARTED_AT)).toBe(false);
    expect(hasIssueHandoff(waiting, ISSUE, STARTED_AT)).toBe(false);
    expect(hasIssueHandoff(failed, ISSUE, STARTED_AT)).toBe(false);
  });

  test('only a confirmed and fired escalation counts as a handoff', () => {
    const fired = run([
      tool(
        'issue_escalate',
        { issueId: ISSUE, fire: true, confirm: true },
        { fired: true, preview: { issueId: ISSUE }, event: { id: 'event-1' } },
      ),
    ]);
    const refused = run([
      tool(
        'issue_escalate',
        { issueId: ISSUE, confirm: true },
        { fired: false, preview: { issueId: ISSUE }, noPendingStep: { reason: 'none' } },
      ),
    ]);
    const preview = run([
      tool('issue_escalate', { issueId: ISSUE }, { fired: false, preview: { issueId: ISSUE } }),
    ]);
    expect(hasIssueHandoff(fired, ISSUE, STARTED_AT)).toBe(true);
    expect(hasIssueHandoff(refused, ISSUE, STARTED_AT)).toBe(false);
    expect(hasIssueHandoff(preview, ISSUE, STARTED_AT)).toBe(false);
  });

  test('unified issue tools count as mutations and handoffs', () => {
    const verdict = run([
      tool(
        'issue',
        { action: 'verdict', issueId: ISSUE, verdict: 'approved' },
        { issueId: ISSUE, runId: 'run-1', verdict: 'approved', notePosted: false },
      ),
    ]);
    const preview = run([
      tool(
        'issue_edit',
        { action: 'move', issueId: ISSUE, to: 'done', preview: true },
        { dispatch: 'fire' },
      ),
    ]);
    const move = run([
      tool('issue_edit', { action: 'move', issueId: ISSUE, to: 'done' }, { id: ISSUE }),
    ]);
    const assign = run([
      tool(
        'issue_dispatch',
        { action: 'assign', issueId: ISSUE, target: { kind: 'actor', actorId: 'a-1' } },
        { issue: { id: ISSUE }, dispatch: { kind: 'agent' } },
      ),
    ]);
    const firedNudge = run([
      tool(
        'issue_dispatch',
        { action: 'nudge', issueId: ISSUE },
        { issue: { id: ISSUE }, outcome: 'fired', retryAt: null, message: null },
      ),
    ]);
    const waitingNudge = run([
      tool(
        'issue_dispatch',
        { action: 'nudge', issueId: ISSUE },
        { issue: { id: ISSUE }, outcome: 'waiting', retryAt: null, message: 'active' },
      ),
    ]);
    const firedEscalation = run([
      tool(
        'issue_dispatch',
        { action: 'escalate', issueId: ISSUE, fire: true, confirm: true },
        { fired: true, preview: { issueId: ISSUE }, event: { id: 'event-1' } },
      ),
    ]);
    const linked = run([
      tool(
        'issue_links',
        { action: 'dependency_add', issueId: ISSUE, dependsOnIssueId: 'issue-2' },
        { ok: true },
      ),
    ]);
    const created = run([
      tool('issue_write', { action: 'create', boardId: 'b-1', title: 'T' }, { id: 'issue-2' }),
    ]);
    expect(hasIssueHandoff(verdict, ISSUE, STARTED_AT)).toBe(true);
    expect(hasIssueHandoff(preview, ISSUE, STARTED_AT)).toBe(false);
    expect(hasIssueHandoff(move, ISSUE, STARTED_AT)).toBe(true);
    expect(hasIssueHandoff(assign, ISSUE, STARTED_AT)).toBe(true);
    expect(hasIssueHandoff(firedNudge, ISSUE, STARTED_AT)).toBe(true);
    expect(hasIssueHandoff(waitingNudge, ISSUE, STARTED_AT)).toBe(false);
    expect(hasIssueHandoff(firedEscalation, ISSUE, STARTED_AT)).toBe(true);
    expect(hasIssueHandoff(linked, ISSUE, STARTED_AT)).toBe(true);
    expect(hasIssueHandoff(created, ISSUE, STARTED_AT)).toBe(false);
  });

  test('handoffs that target another issue do not suppress the notice', () => {
    const events = run([
      tool(
        'issue_nudge',
        { issueId: 'issue-2' },
        { issue: { id: 'issue-2' }, outcome: 'fired', retryAt: null, message: null },
      ),
    ]);
    expect(hasIssueHandoff(events, ISSUE, STARTED_AT)).toBe(false);
  });
});
