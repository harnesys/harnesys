import { describe, expect, test } from 'bun:test';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { MemoryIssues } from './create-issue.use-case.fakes.ts';
import { StubIssueFire } from './create-issue.use-case.work-fakes.ts';
import { MemoryIssueExecutionJournal } from './dispatch-issue-journal.fakes.ts';
import {
  board,
  deps,
  executionRow,
  issue,
  NOW,
  ORG,
  RecordingEvents,
  ruleRecord,
  SpyRuleNotifier,
} from './issue-rule-fire.fixtures.ts';
import { fireIssueRules } from './issue-rule-fire.ts';

class FailingIssues extends MemoryIssues {
  override async update(): Promise<IssueRecord> {
    throw new Error('persist failed');
  }
}

describe('fireIssueRules notifications', () => {
  test('a failed rule outcome persist produces no notification', async () => {
    const issues = new FailingIssues();
    await issues.insert(issue());
    const events = new RecordingEvents();
    const notifier = new SpyRuleNotifier(issues);
    await expect(
      fireIssueRules(deps(issues, events, notifier), {
        orgId: ORG,
        issue: issue(),
        board: board(),
        explicitAssignment: null,
        byActorId: null,
      }),
    ).rejects.toThrow('persist failed');
    expect(notifier.calls).toBe(0);
    expect(events.events.some((event) => event.type === 'rule-notification')).toBe(false);
  });

  test('notifies only after the rule outcome is persisted', async () => {
    const issues = new MemoryIssues();
    await issues.insert(issue());
    const events = new RecordingEvents();
    const notifier = new SpyRuleNotifier(issues);
    const result = await fireIssueRules(deps(issues, events, notifier), {
      orgId: ORG,
      issue: issue(),
      board: board(),
      explicitAssignment: null,
      byActorId: null,
    });
    expect(result.issue.statusKey).toBe('done');
    expect(notifier.calls).toBe(1);
    expect(notifier.persistedStatus).toBe('done');
    expect(events.events.some((event) => event.type === 'rule-notification')).toBe(true);
  });
});

describe('fireIssueRules attempts and run cap', () => {
  test('an attempts rule reads the journal snapshot in the create path', async () => {
    const rules = [
      ruleRecord(
        'rule-attempts',
        [{ type: 'set_status', statusKey: 'done' }],
        [{ type: 'attempts', scope: 'status', op: 'gte', value: 1 }],
      ),
    ];
    const run = async (journal?: MemoryIssueExecutionJournal) => {
      const issues = new MemoryIssues();
      await issues.insert(issue());
      const result = await fireIssueRules(
        deps(issues, new RecordingEvents(), new SpyRuleNotifier(issues), { journal, rules }),
        {
          orgId: ORG,
          issue: issue(),
          board: { ...board(), rules },
          explicitAssignment: null,
          byActorId: null,
        },
      );
      return result.issue.statusKey;
    };
    expect(await run()).toBe('doing');
    const withHistory = await run(
      new MemoryIssueExecutionJournal([
        executionRow({ id: 'exec-1', outcome: 'completed', settledAt: NOW }),
      ]),
    );
    expect(withHistory).toBe('done');
  });

  test('a rule assign is automatic: the run cap suppresses the dispatch', async () => {
    const issues = new MemoryIssues();
    await issues.insert(issue());
    const events = new RecordingEvents();
    const notifier = new SpyRuleNotifier(issues);
    const fire = new StubIssueFire();
    const rules = [
      ruleRecord('rule-assign', [
        { type: 'assign', target: { kind: 'actor', actorId: 'actor-agent-1' } },
      ]),
    ];
    const journal = new MemoryIssueExecutionJournal([
      executionRow({ id: 'exec-1', outcome: 'completed', settledAt: NOW }),
      executionRow({ id: 'exec-2', outcome: 'failed', settledAt: NOW, runId: 'run-2' }),
    ]);
    const result = await fireIssueRules(
      deps(issues, events, notifier, { journal, rules, maxRunsPerStatus: 2, fire }),
      {
        orgId: ORG,
        issue: issue(),
        board: { ...board(), maxRunsPerStatus: 2, rules },
        explicitAssignment: null,
        byActorId: null,
      },
    );
    expect(fire.requests).toHaveLength(0);
    expect(result.issue.statusKey).toBe('doing');
    expect(issues.rows.get('issue-1')?.blockedReason).toBe('run cap reached: 2 runs in doing');
    expect(issues.rows.get('issue-1')?.fireTrail.at(-1)?.outcome).toBe('suppressed');
  });
});
