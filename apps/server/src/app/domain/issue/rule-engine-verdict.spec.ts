import { describe, expect, test } from 'bun:test';
import type { RunSettledOutcome, RunSettledTrigger } from '@harnesys/contracts';
import { RuleTriggerSchema, RunSettledTriggerSchema } from '@harnesys/contracts';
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

  test('noVerdict: false with verdicts is accepted and behaves as the verdict filter', () => {
    const parsed = RunSettledTriggerSchema.safeParse({
      type: 'run_settled',
      outcomes: ['completed'],
      verdicts: ['approved'],
      noVerdict: false,
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success) {
      return;
    }
    const rules = [
      rule({
        id: 'r-verdict-false',
        trigger: parsed.data,
        actions: [{ type: 'add_label', labelId: 'label-frontend' }],
      }),
    ];
    const approved = runRules({
      rules,
      event: settled('completed', 'approved'),
      issue: issue(),
      refs: defaultRefs,
    });
    expect(approved.matchedRuleIds).toEqual(['r-verdict-false']);
    const rejected = runRules({
      rules,
      event: settled('completed', 'rejected'),
      issue: issue(),
      refs: defaultRefs,
    });
    expect(rejected.matchedRuleIds).toEqual([]);
    const absent = runRules({
      rules,
      event: settled('completed'),
      issue: issue(),
      refs: defaultRefs,
    });
    expect(absent.matchedRuleIds).toEqual([]);
  });

  test('noVerdict: false alone matches any verdict', () => {
    const trigger: RunSettledTrigger = {
      type: 'run_settled',
      outcomes: ['completed'],
      noVerdict: false,
    };
    for (const event of [settled('completed'), settled('completed', 'approved')]) {
      expect(triggerMatches(trigger, event)).toBe(true);
    }
  });

  test('RuleTriggerSchema round-trips noVerdict: false', () => {
    const parsed = RuleTriggerSchema.safeParse({
      type: 'run_settled',
      outcomes: ['completed'],
      verdicts: ['approved'],
      noVerdict: false,
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success) {
      return;
    }
    const resaved = RuleTriggerSchema.safeParse(parsed.data);
    expect(resaved.success).toBe(true);
    if (!resaved.success) {
      return;
    }
    expect(resaved.data).toEqual(parsed.data);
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

  function noVerdict(statusKey?: string) {
    return rule({
      id: 'r-no-verdict',
      trigger: {
        type: 'run_settled',
        outcomes: ['completed'],
        noVerdict: true,
        ...(statusKey === undefined ? {} : { statusKey }),
      },
      actions: [{ type: 'add_label', labelId: 'label-frontend' }],
    });
  }

  test('a no-verdict rule matches only a run that recorded no verdict', () => {
    const rules = [noVerdict()];
    const absent = runRules({
      rules,
      event: settled('completed'),
      issue: issue(),
      refs: defaultRefs,
    });
    expect(absent.matchedRuleIds).toEqual(['r-no-verdict']);

    for (const verdict of ['approved', 'rejected']) {
      const recorded = runRules({
        rules,
        event: settled('completed', verdict),
        issue: issue(),
        refs: defaultRefs,
      });
      expect(recorded.matchedRuleIds).toEqual([]);
      expect(recorded.addLabelIds).toEqual([]);
    }
  });

  test('no-verdict still gates the source column and the outcome', () => {
    const rules = [noVerdict('review')];
    const wrongStatus = runRules({
      rules,
      event: settled('completed', undefined, 'doing'),
      issue: issue(),
      refs: defaultRefs,
    });
    expect(wrongStatus.matchedRuleIds).toEqual([]);
    const wrongOutcome = runRules({
      rules,
      event: settled('failed', undefined, 'review'),
      issue: issue(),
      refs: defaultRefs,
    });
    expect(wrongOutcome.matchedRuleIds).toEqual([]);
    const matched = runRules({
      rules,
      event: settled('completed', undefined, 'review'),
      issue: issue(),
      refs: defaultRefs,
    });
    expect(matched.matchedRuleIds).toEqual(['r-no-verdict']);
  });

  test('ignoreVerdicts lists a no-verdict rule but never bypasses it', () => {
    const trigger: RunSettledTrigger = {
      type: 'run_settled',
      outcomes: ['completed'],
      noVerdict: true,
    };
    expect(triggerMatches(trigger, settled('completed'), { ignoreVerdicts: true })).toBe(true);
    expect(triggerMatches(trigger, settled('completed'))).toBe(true);
    expect(
      triggerMatches(trigger, settled('completed', 'approved'), { ignoreVerdicts: true }),
    ).toBe(false);
    expect(triggerMatches(trigger, settled('completed', 'approved'))).toBe(false);
  });
});
