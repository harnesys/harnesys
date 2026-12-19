import { describe, expect, test } from 'bun:test';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { applyDispatchResult } from './apply-dispatch-result.ts';
import { MemoryIssues } from './create-issue.use-case.fakes.ts';
import { issueRecord, RecordingEvents } from './dispatch-issue-execution.fakes.ts';

const ORG = 'org-1';

function setup(issue: IssueRecord) {
  const issues = new MemoryIssues();
  issues.rows.set(issue.id, issue);
  const events = new RecordingEvents();
  return { issues, events, issue };
}

function context(issues: MemoryIssues, events: RecordingEvents, issue: IssueRecord) {
  return {
    ports: { issues, events },
    orgId: ORG,
    issue,
    agentId: 'agent-1',
    ruleId: 'rule-1',
    now: new Date('2026-01-01T00:00:00.000Z').toISOString(),
  };
}

describe('applyDispatchResult', () => {
  test('a blocked dispatch records a failed trail entry and a retry window', async () => {
    const { issues, events, issue } = setup(issueRecord({ orgId: ORG }));
    await applyDispatchResult(context(issues, events, issue), {
      kind: 'blocked',
      notification: 'needs a worktree for branch main',
    });
    const stored = issues.rows.get(issue.id);
    expect(stored?.retryAt).toBe('2026-01-01T00:02:00.000Z');
    expect(stored?.blockedReason).toBeNull();
    expect(stored?.fireTrail.at(-1)).toMatchObject({ outcome: 'failed', ruleId: 'rule-1' });
  });

  test('a script gate block stores blockedReason without a retry mark or failed trail', async () => {
    const { issues, events, issue } = setup(
      issueRecord({ orgId: ORG, retryAt: '2026-01-01T00:00:00.000Z' }),
    );
    await applyDispatchResult(context(issues, events, issue), {
      kind: 'blocked',
      notification: 'script gate validate is still running',
      blockedBy: 'script',
    });
    const stored = issues.rows.get(issue.id);
    expect(stored?.blockedReason).toBe('script gate validate is still running');
    expect(stored?.retryAt).toBeNull();
    expect(stored?.fireTrail).toEqual(issue.fireTrail);
  });

  test('a worktree failure records the same failed trail entry and retry window', async () => {
    const { issues, events, issue } = setup(issueRecord({ orgId: ORG }));
    await applyDispatchResult(context(issues, events, issue), {
      kind: 'worktree-failed',
      notification: 'worktree creation failed: exec-failed',
    });
    const stored = issues.rows.get(issue.id);
    expect(stored?.retryAt).toBe('2026-01-01T00:02:00.000Z');
    expect(stored?.fireTrail.at(-1)).toMatchObject({
      outcome: 'failed',
      error: 'worktree creation failed: exec-failed',
    });
  });

  test('an idempotent dispatch clears a stale retry mark', async () => {
    const { issues, events, issue } = setup(
      issueRecord({ orgId: ORG, retryAt: '2026-01-01T00:00:00.000Z', blockedReason: 'stale' }),
    );
    await applyDispatchResult(context(issues, events, issue), { kind: 'idempotent' });
    const stored = issues.rows.get(issue.id);
    expect(stored?.retryAt).toBeNull();
    expect(stored?.blockedReason).toBeNull();
  });

  test('a successful dispatch changes nothing', async () => {
    const { issues, events, issue } = setup(issueRecord({ orgId: ORG }));
    await applyDispatchResult(context(issues, events, issue), {
      kind: 'dispatched',
      runId: 'run-1',
      outcome: 'fired',
    });
    const stored = issues.rows.get(issue.id);
    expect(stored?.retryAt).toBeNull();
    expect(stored?.fireTrail).toEqual(issue.fireTrail);
  });
});
