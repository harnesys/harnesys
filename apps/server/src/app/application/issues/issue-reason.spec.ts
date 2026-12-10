import { describe, expect, test } from 'bun:test';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import {
  AGENT_ACTOR_ID,
  ANCHOR,
  board,
  boardStatusWithMaxRuns,
  dependency,
  deps,
  directorySnapshot,
  execution,
  MemoryJournal,
  record,
  rule,
  STATUS_IN_PROGRESS,
  USER_ACTOR_ID,
} from './issue-reason.fakes.ts';
import {
  buildIssueReason,
  buildIssueReasons,
  type IssueReasonCard,
  type IssueReasonFacts,
  issueJournalFacts,
} from './issue-reason.ts';

function facts(parts: Partial<IssueReasonFacts> = {}): IssueReasonFacts {
  return {
    orgId: 'org-1',
    issue: record(),
    board: board(),
    activeExecution: null,
    attempts: { status: 0, assignee: 0, byRule: {} },
    dependencies: [],
    lastSettled: null,
    isDependencyClosed: async (issueId: string) => issueId === 'closed',
    ...parts,
  };
}

describe('fixtures', () => {
  test('each board and directory snapshot owns fresh mutable state', () => {
    const first = board();
    first.statuses.pop();
    expect(board().statuses).toHaveLength(3);
    expect(directorySnapshot()).not.toBe(directorySnapshot());
  });
});

describe('buildIssueReason', () => {
  test('open blocker plus failing label guard yields waiting-blockers, not blocked-by-guard', async () => {
    const result = await buildIssueReason(
      deps(new MemoryJournal([], 0), new Set(['label-1'])),
      facts({
        dependencies: [dependency()],
        board: board({
          rules: [
            rule({
              trigger: { type: 'status_entered', statusKey: STATUS_IN_PROGRESS },
              guards: [{ check: { type: 'has_label', labelId: 'label-1' }, onFail: 'block' }],
              actions: [{ type: 'assign', target: { kind: 'actor', actorId: AGENT_ACTOR_ID } }],
            }),
          ],
        }),
      }),
    );
    expect(result?.code).toBe('waiting-blockers');
  });

  test('cap reached uses the status override and the cap text as detail', async () => {
    const result = await buildIssueReason(
      deps(new MemoryJournal([], 12)),
      facts({
        attempts: { status: 12, assignee: 0, byRule: {} },
        board: board({ statuses: boardStatusWithMaxRuns(12) }),
      }),
    );
    expect(result).toEqual({
      code: 'cap-reached',
      detail: 'run cap reached: 12 runs in in-progress',
    });
  });

  test('completed run inside the occupancy is completed-awaiting-transition', async () => {
    const settled = execution();
    const result = await buildIssueReason(
      deps(new MemoryJournal([settled], 0)),
      facts({ lastSettled: settled }),
    );
    expect(result?.code).toBe('completed-awaiting-transition');
  });

  test('completed run outside the occupancy falls through to no-rule-matched', async () => {
    const settled = execution({ requestedStatus: 'triage' });
    const result = await buildIssueReason(
      deps(new MemoryJournal([settled], 0)),
      facts({ lastSettled: settled }),
    );
    expect(result).toEqual({
      code: 'no-rule-matched',
      detail: 'no rule matches the current status',
    });
  });

  test('failed run with a matching rule owned by the settled agent is same-assignee', async () => {
    const assignAgent = rule({
      trigger: { type: 'status_entered', statusKey: STATUS_IN_PROGRESS },
      actions: [{ type: 'assign', target: { kind: 'actor', actorId: AGENT_ACTOR_ID } }],
    });
    const onFailed = rule({
      trigger: { type: 'run_settled', outcomes: ['failed'] },
      actions: [{ type: 'assign', target: { kind: 'actor', actorId: AGENT_ACTOR_ID } }],
    });
    const settled = execution({ outcome: 'failed', agentId: 'agent-1' });
    const result = await buildIssueReason(
      deps(new MemoryJournal([settled], 0)),
      facts({
        board: board({ rules: [assignAgent, onFailed] }),
        lastSettled: settled,
      }),
    );
    expect(result?.code).toBe('same-assignee');
  });

  test('failed run with a matching rule that assigns a human is no-rule-matched', async () => {
    const onFailed = rule({
      trigger: { type: 'run_settled', outcomes: ['failed'] },
      actions: [{ type: 'assign', target: { kind: 'actor', actorId: USER_ACTOR_ID } }],
    });
    const settled = execution({ outcome: 'failed' });
    const result = await buildIssueReason(
      deps(new MemoryJournal([settled], 0)),
      facts({
        board: board({ rules: [onFailed] }),
        lastSettled: settled,
      }),
    );
    expect(result).toEqual({
      code: 'no-rule-matched',
      detail: 'no matched rule assigned an executor',
    });
  });

  test('failed run without any run_settled rule is failed-no-rule', async () => {
    const settled = execution({ outcome: 'failed' });
    const result = await buildIssueReason(
      deps(new MemoryJournal([settled], 0)),
      facts({ lastSettled: settled }),
    );
    expect(result?.code).toBe('failed-no-rule');
  });

  test('blocking guard without blockers is blocked-by-guard', async () => {
    const result = await buildIssueReason(
      deps(new MemoryJournal([], 0)),
      facts({
        board: board({
          rules: [
            rule({
              trigger: { type: 'status_entered', statusKey: STATUS_IN_PROGRESS },
              guards: [{ check: { type: 'has_source' }, onFail: 'block' }],
            }),
          ],
        }),
      }),
    );
    expect(result).toEqual({ code: 'blocked-by-guard', detail: 'a source repository is required' });
  });

  test('legacy occupancy with an in-flight execution is running', async () => {
    const active = execution({ state: 'active' });
    const result = await buildIssueReason(
      deps(new MemoryJournal([active], 0)),
      facts({
        issue: record({ statusEnteredAt: null }),
        activeExecution: active,
      }),
    );
    expect(result?.code).toBe('running');
  });

  test('backlog status is status-not-started', async () => {
    const result = await buildIssueReason(
      deps(new MemoryJournal([], 0)),
      facts({
        issue: record({ statusKey: 'triage' }),
      }),
    );
    expect(result?.code).toBe('status-not-started');
  });

  test('terminal status is done regardless of the run outcome', async () => {
    const settled = execution();
    const result = await buildIssueReason(
      deps(new MemoryJournal([settled], 0)),
      facts({
        issue: record({ statusKey: 'shipped' }),
        lastSettled: settled,
      }),
    );
    expect(result).toEqual({ code: 'done', detail: 'status shipped is terminal' });
  });

  test('no board yields no-rule-matched for open cards, done for archived', async () => {
    const open = await buildIssueReason(deps(new MemoryJournal([], 0)), facts({ board: null }));
    expect(open).toEqual({ code: 'no-rule-matched', detail: 'no rule matches the current status' });
    const archived = await buildIssueReason(
      deps(new MemoryJournal([], 0)),
      facts({
        board: null,
        issue: record({ archivedAt: ANCHOR }),
      }),
    );
    expect(archived?.code).toBe('done');
  });
});

function card(factsParts: Partial<IssueReasonFacts>, rows: IssueExecution[]): IssueReasonCard {
  return { facts: facts(factsParts), executions: rows };
}

describe('buildIssueReasons', () => {
  test('matches per-issue buildIssueReason for every card on a multi-code fixture', async () => {
    const active = execution({ state: 'active' });
    const completed = execution({ id: 'exec-2', runId: 'run-2' });
    const failed = execution({ id: 'exec-3', runId: 'run-3', outcome: 'failed' });
    const cards: IssueReasonCard[] = [
      card({ activeExecution: active }, [active]),
      card({ lastSettled: completed }, [completed]),
      card({ lastSettled: failed }, [failed]),
      card({ issue: record({ statusKey: 'triage' }) }, []),
      card({ issue: record({ statusKey: 'shipped' }), lastSettled: completed }, [completed]),
      card(
        {
          attempts: { status: 12, assignee: 0, byRule: {} },
          board: board({ statuses: boardStatusWithMaxRuns(12) }),
        },
        [],
      ),
      card({ dependencies: [dependency()] }, []),
      card(
        {
          board: board({
            rules: [
              rule({
                trigger: { type: 'status_entered', statusKey: STATUS_IN_PROGRESS },
                guards: [{ check: { type: 'has_source' }, onFail: 'block' }],
              }),
            ],
          }),
        },
        [],
      ),
      card({ board: null }, []),
      card({ board: null, issue: record({ archivedAt: ANCHOR }) }, []),
    ];
    const shared = deps(new MemoryJournal([], 0));
    const results = await buildIssueReasons(
      { labels: shared.labels, snapshot: directorySnapshot() },
      cards,
    );
    for (const [index, item] of cards.entries()) {
      const perIssue = await buildIssueReason(
        deps(new MemoryJournal(item.executions, 0)),
        item.facts,
      );
      expect(results[index]).toEqual(perIssue);
    }
  });

  test('codes across the fixture cover the fixed priority', async () => {
    const active = execution({ state: 'active' });
    const completed = execution({ id: 'exec-2', runId: 'run-2' });
    const cards: IssueReasonCard[] = [
      card({ activeExecution: active }, [active]),
      card({ issue: record({ statusKey: 'triage' }) }, []),
      card(
        {
          attempts: { status: 12, assignee: 0, byRule: {} },
          board: board({ statuses: boardStatusWithMaxRuns(12) }),
        },
        [],
      ),
      card({ dependencies: [dependency()] }, []),
      card({ lastSettled: completed }, [completed]),
      card({ board: null }, []),
    ];
    const shared = deps(new MemoryJournal([], 0));
    const results = await buildIssueReasons(
      { labels: shared.labels, snapshot: directorySnapshot() },
      cards,
    );
    expect(results.map((reason) => reason?.code)).toEqual([
      'running',
      'status-not-started',
      'cap-reached',
      'waiting-blockers',
      'completed-awaiting-transition',
      'no-rule-matched',
    ]);
  });
});

describe('issueJournalFacts', () => {
  test('derives attempts, lastSettled, and activeExecution like the per-issue journal reads', async () => {
    const active = execution({ state: 'active', outcome: null, settledAt: null });
    const newer = execution({
      id: 'exec-2',
      runId: 'run-2',
      ruleId: 'rule-9',
      settledAt: '2025-12-31T03:00:00.000Z',
    });
    const older = execution({
      id: 'exec-3',
      runId: 'run-3',
      ruleId: 'rule-9',
      settledAt: '2025-12-31T01:00:00.000Z',
    });
    const otherStatus = execution({ id: 'exec-4', runId: 'run-4', requestedStatus: 'triage' });
    const inFlight = execution({ id: 'exec-5', runId: 'run-5', outcome: null, settledAt: null });
    const rows = [active, inFlight, newer, older, otherStatus];
    const journalFacts = issueJournalFacts(record(), rows);
    expect(journalFacts.activeExecution).toBe(active);
    expect(journalFacts.lastSettled).toBe(newer);
    expect(journalFacts.attempts.status).toBe(2);
    expect(journalFacts.attempts.assignee).toBe(0);
    expect(journalFacts.attempts.byRule).toEqual({ 'rule-9': 2 });
  });

  test('counts assignee attempts only for the current assignee and skips runs without runId', async () => {
    const assigned = execution({ runId: 'run-1', agentId: 'agent-1' });
    const otherAgent = execution({ id: 'exec-2', runId: 'run-2', agentId: 'agent-2' });
    const noRun = execution({ id: 'exec-3', runId: null, outcome: 'failed' });
    const journalFacts = issueJournalFacts(record({ assigneeAgentId: 'agent-1' }), [
      noRun,
      otherAgent,
      assigned,
    ]);
    expect(journalFacts.attempts.status).toBe(2);
    expect(journalFacts.attempts.assignee).toBe(1);
    expect(journalFacts.lastSettled).toBe(noRun);
  });
});
