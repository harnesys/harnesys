import { describe, expect, test } from 'bun:test';
import type { RunSettledOutcome } from '@harnesys/contracts';
import { defaultRefs, issue, rule } from './rule-engine.fixtures.ts';
import { type RuleEvent, runRules } from './rule-engine.ts';

describe('run_settled trigger outcomes', () => {
  function settled(outcome: RunSettledOutcome): RuleEvent {
    return { type: 'run_settled', outcome };
  }

  test('a rule fires only when the settled outcome is listed', () => {
    const rules = [
      rule({
        id: 'r-settled',
        trigger: { type: 'run_settled', outcomes: ['completed'] },
        actions: [{ type: 'add_label', labelId: 'label-frontend' }],
      }),
    ];
    const matched = runRules({
      rules,
      event: settled('completed'),
      issue: issue(),
      refs: defaultRefs,
    });
    expect(matched.matchedRuleIds).toEqual(['r-settled']);
    expect(matched.addLabelIds).toEqual(['label-frontend']);

    const notListed = runRules({
      rules,
      event: settled('failed'),
      issue: issue(),
      refs: defaultRefs,
    });
    expect(notListed.matchedRuleIds).toEqual([]);
    expect(notListed.addLabelIds).toEqual([]);
  });

  test('a legacy backfilled rule (without cancelled) never matches cancelled', () => {
    const legacy = runRules({
      rules: [
        rule({
          id: 'r-legacy',
          trigger: {
            type: 'run_settled',
            outcomes: ['completed', 'failed', 'budget-exhausted'],
          },
          actions: [{ type: 'add_label', labelId: 'label-frontend' }],
        }),
      ],
      event: settled('cancelled'),
      issue: issue(),
      refs: defaultRefs,
    });
    expect(legacy.matchedRuleIds).toEqual([]);
    expect(legacy.addLabelIds).toEqual([]);

    const explicit = runRules({
      rules: [
        rule({
          id: 'r-cancel',
          trigger: { type: 'run_settled', outcomes: ['cancelled'] },
          actions: [{ type: 'add_label', labelId: 'label-frontend' }],
        }),
      ],
      event: settled('cancelled'),
      issue: issue(),
      refs: defaultRefs,
    });
    expect(explicit.matchedRuleIds).toEqual(['r-cancel']);
    expect(explicit.addLabelIds).toEqual(['label-frontend']);
  });
});

describe('run_settled source column', () => {
  function settled(outcome: RunSettledOutcome, statusKey?: string): RuleEvent {
    return statusKey === undefined
      ? { type: 'run_settled', outcome }
      : { type: 'run_settled', outcome, statusKey };
  }

  function pinned(statusKey: string) {
    return rule({
      id: 'r-pinned',
      trigger: { type: 'run_settled', outcomes: ['completed'], statusKey },
      actions: [{ type: 'add_label', labelId: 'label-frontend' }],
    });
  }

  function global() {
    return rule({
      id: 'r-global',
      trigger: { type: 'run_settled', outcomes: ['completed'] },
      actions: [{ type: 'add_label', labelId: 'label-frontend' }],
    });
  }

  test('a pinned rule fires in its own column and not in another', () => {
    const own = runRules({
      rules: [pinned('b')],
      event: settled('completed', 'b'),
      issue: issue(),
      refs: defaultRefs,
    });
    expect(own.matchedRuleIds).toEqual(['r-pinned']);

    const other = runRules({
      rules: [pinned('b')],
      event: settled('completed', 'c'),
      issue: issue(),
      refs: defaultRefs,
    });
    expect(other.matchedRuleIds).toEqual([]);
    expect(other.addLabelIds).toEqual([]);
  });

  test('a global rule fires in any column and without a status', () => {
    for (const event of [
      settled('completed', 'b'),
      settled('completed', 'c'),
      settled('completed'),
    ]) {
      const outcome = runRules({
        rules: [global()],
        event,
        issue: issue(),
        refs: defaultRefs,
      });
      expect(outcome.matchedRuleIds).toEqual(['r-global']);
    }
  });

  test('a pinned rule does not fire when the settle event carries no status', () => {
    const outcome = runRules({
      rules: [pinned('b')],
      event: settled('completed'),
      issue: issue(),
      refs: defaultRefs,
    });
    expect(outcome.matchedRuleIds).toEqual([]);
  });
});

describe('attempts condition', () => {
  function attemptsRule(
    condition: { scope: 'status' | 'assignee' | 'rule'; op: 'gte' | 'eq' | 'lt'; value: number },
    id = 'r-attempts',
  ) {
    return rule({ id, conditions: [{ type: 'attempts', ...condition }] });
  }

  test('evaluates status scope per op and value', () => {
    const rules = [attemptsRule({ scope: 'status', op: 'gte', value: 1 })];
    const matched = runRules({
      rules,
      event: { type: 'status_entered', statusKey: 'a' },
      issue: issue({ attempts: { status: 1, assignee: 0, byRule: {} } }),
      refs: defaultRefs,
    });
    expect(matched.matchedRuleIds).toEqual(['r-attempts']);

    const below = runRules({
      rules,
      event: { type: 'status_entered', statusKey: 'a' },
      issue: issue({ attempts: { status: 0, assignee: 0, byRule: {} } }),
      refs: defaultRefs,
    });
    expect(below.matchedRuleIds).toEqual([]);
  });

  test('evaluates assignee and rule scopes', () => {
    const assignee = runRules({
      rules: [attemptsRule({ scope: 'assignee', op: 'eq', value: 2 }, 'r-assignee')],
      event: { type: 'status_entered', statusKey: 'a' },
      issue: issue({ attempts: { status: 0, assignee: 2, byRule: {} } }),
      refs: defaultRefs,
    });
    expect(assignee.matchedRuleIds).toEqual(['r-assignee']);

    const byRule = runRules({
      rules: [attemptsRule({ scope: 'rule', op: 'lt', value: 3 }, 'r-rule')],
      event: { type: 'status_entered', statusKey: 'a' },
      issue: issue({ attempts: { status: 0, assignee: 0, byRule: { 'r-rule': 2 } } }),
      refs: defaultRefs,
    });
    expect(byRule.matchedRuleIds).toEqual(['r-rule']);
  });

  test('a missing byRule entry counts as 0', () => {
    const eqZero = runRules({
      rules: [attemptsRule({ scope: 'rule', op: 'eq', value: 0 })],
      event: { type: 'status_entered', statusKey: 'a' },
      issue: issue({ attempts: { status: 5, assignee: 5, byRule: {} } }),
      refs: defaultRefs,
    });
    expect(eqZero.matchedRuleIds).toEqual(['r-attempts']);

    const gteOne = runRules({
      rules: [attemptsRule({ scope: 'rule', op: 'gte', value: 1 })],
      event: { type: 'status_entered', statusKey: 'a' },
      issue: issue({ attempts: { status: 5, assignee: 5, byRule: {} } }),
      refs: defaultRefs,
    });
    expect(gteOne.matchedRuleIds).toEqual([]);
  });

  test('a missing attempts context never matches and never throws', () => {
    for (const condition of [
      { scope: 'status', op: 'gte', value: 0 },
      { scope: 'assignee', op: 'lt', value: 100 },
      { scope: 'rule', op: 'eq', value: 0 },
    ] as const) {
      const outcome = runRules({
        rules: [attemptsRule({ ...condition })],
        event: { type: 'status_entered', statusKey: 'a' },
        issue: issue(),
        refs: defaultRefs,
      });
      expect(outcome.matchedRuleIds).toEqual([]);
    }
  });
});

describe('redispatch action', () => {
  test('collects a redispatch for the current assignee without an explicit agent', () => {
    const outcome = runRules({
      rules: [
        rule({
          id: 'r-again',
          trigger: { type: 'run_settled', outcomes: ['failed'] },
          actions: [{ type: 'redispatch' }],
        }),
      ],
      event: { type: 'run_settled', outcome: 'failed' },
      issue: issue(),
      refs: defaultRefs,
    });
    expect(outcome.redispatches).toEqual([{ ruleId: 'r-again', agentId: null }]);
  });

  test('collects a redispatch for the specified agent and deduplicates', () => {
    const outcome = runRules({
      rules: [
        rule({
          id: 'r-again',
          actions: [
            { type: 'redispatch', agentId: 'agent-2' },
            { type: 'redispatch', agentId: 'agent-2' },
          ],
        }),
      ],
      event: { type: 'status_entered', statusKey: 'a' },
      issue: issue(),
      refs: defaultRefs,
    });
    expect(outcome.redispatches).toEqual([{ ruleId: 'r-again', agentId: 'agent-2' }]);
  });

  test('an unknown explicit agent is a dead-ref skip', () => {
    const outcome = runRules({
      rules: [
        rule({
          id: 'r-again',
          actions: [{ type: 'redispatch', agentId: 'agent-ghost' }],
        }),
      ],
      event: { type: 'status_entered', statusKey: 'a' },
      issue: issue(),
      refs: defaultRefs,
    });
    expect(outcome.redispatches).toEqual([]);
    expect(outcome.skippedRules).toEqual([{ ruleId: 'r-again', reason: 'dead-ref' }]);
  });
});
