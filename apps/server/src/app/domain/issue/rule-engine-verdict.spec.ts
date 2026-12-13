import { describe, expect, test } from 'bun:test';
import type { RunSettledOutcome, RunSettledTrigger } from '@harnesys/contracts';
import { defaultRefs, issue, rule } from './rule-engine.fixtures.ts';
import { type RuleEvent, runRules, triggerMatches } from './rule-engine.ts';

describe('run_settled verdict filter', () => {
  function settled(outcome: RunSettledOutcome, verdict?: string, statusKey?: string): RuleEvent {
    return {
      type: 'run_settled',
      outcome,
      ...(verdict === undefined ? {} : { verdict }),
      ...(statusKey === undefined ? {} : { statusKey }),
    };
  }

  function filtered(verdicts: string[], statusKey?: string) {
    return rule({
      id: 'r-verdict',
      trigger: {
        type: 'run_settled',
        outcomes: ['completed'],
        verdicts,
        ...(statusKey === undefined ? {} : { statusKey }),
      },
      actions: [{ type: 'add_label', labelId: 'label-frontend' }],
    });
  }

  test('a filtered rule matches only a listed verdict', () => {
    const rules = [filtered(['approved', 'rejected'])];
    const approved = runRules({
      rules,
      event: settled('completed', 'approved'),
      issue: issue(),
      refs: defaultRefs,
    });
    expect(approved.matchedRuleIds).toEqual(['r-verdict']);
    expect(approved.addLabelIds).toEqual(['label-frontend']);

    const other = runRules({
      rules,
      event: settled('completed', 'pending'),
      issue: issue(),
      refs: defaultRefs,
    });
    expect(other.matchedRuleIds).toEqual([]);
    expect(other.addLabelIds).toEqual([]);
  });

  test('a run without a verdict never matches a filtered rule', () => {
    const outcome = runRules({
      rules: [filtered(['approved'])],
      event: settled('completed'),
      issue: issue(),
      refs: defaultRefs,
    });
    expect(outcome.matchedRuleIds).toEqual([]);
  });

  test('an unfiltered rule matches whether or not the run carries a verdict', () => {
    const rules = [
      rule({
        id: 'r-unfiltered',
        trigger: { type: 'run_settled', outcomes: ['completed'] },
        actions: [{ type: 'add_label', labelId: 'label-frontend' }],
      }),
    ];
    for (const event of [settled('completed'), settled('completed', 'approved')]) {
      const outcome = runRules({ rules, event, issue: issue(), refs: defaultRefs });
      expect(outcome.matchedRuleIds).toEqual(['r-unfiltered']);
    }
  });

  test('outcome and source column still gate a verdict rule', () => {
    const rules = [filtered(['approved'], 'review')];
    const wrongStatus = runRules({
      rules,
      event: settled('completed', 'approved', 'doing'),
      issue: issue(),
      refs: defaultRefs,
    });
    expect(wrongStatus.matchedRuleIds).toEqual([]);

    const wrongOutcome = runRules({
      rules,
      event: settled('failed', 'approved', 'review'),
      issue: issue(),
      refs: defaultRefs,
    });
    expect(wrongOutcome.matchedRuleIds).toEqual([]);

    const matched = runRules({
      rules,
      event: settled('completed', 'approved', 'review'),
      issue: issue(),
      refs: defaultRefs,
    });
    expect(matched.matchedRuleIds).toEqual(['r-verdict']);
  });

  test('ignoreVerdicts bypasses only the verdict filter', () => {
    const trigger: RunSettledTrigger = {
      type: 'run_settled',
      outcomes: ['completed'],
      verdicts: ['approved'],
    };
    expect(triggerMatches(trigger, settled('completed'), { ignoreVerdicts: true })).toBe(true);
    expect(triggerMatches(trigger, settled('completed'))).toBe(false);
    expect(triggerMatches(trigger, settled('failed'), { ignoreVerdicts: true })).toBe(false);
  });
});
