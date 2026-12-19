import { describe, expect, test } from 'bun:test';
import type {
  ScriptSettledOutcome,
  ScriptSettledTrigger,
  TriggerScript,
} from '@harnesys/contracts';
import { defaultRefs, issue, rule } from './rule-engine.fixtures.ts';
import { type RuleEvent, runRules, triggerMatches } from './rule-engine.ts';

const SCRIPT: TriggerScript = {
  command: 'echo ok',
  shell: 'bash',
  timeoutS: 30,
};

function scriptSettledEvent(
  outcome: ScriptSettledOutcome,
  parts: { step?: string; statusKey?: string; verdict?: string } = {},
): RuleEvent {
  return {
    type: 'script_settled',
    outcome,
    step: parts.step ?? 'lint',
    ...(parts.statusKey === undefined ? {} : { statusKey: parts.statusKey }),
    ...(parts.verdict === undefined ? {} : { verdict: parts.verdict }),
  };
}

function scriptTrigger(parts: Partial<ScriptSettledTrigger> = {}): ScriptSettledTrigger {
  return {
    type: 'script_settled',
    step: 'lint',
    outcomes: ['completed'],
    ...parts,
  };
}

describe('triggerMatches script_settled', () => {
  test('requires the same step and a listed outcome', () => {
    expect(triggerMatches(scriptTrigger(), scriptSettledEvent('completed'))).toBe(true);
    expect(triggerMatches(scriptTrigger(), scriptSettledEvent('failed'))).toBe(false);
    expect(triggerMatches(scriptTrigger(), scriptSettledEvent('completed', { step: 'test' }))).toBe(
      false,
    );
    expect(
      triggerMatches(
        scriptTrigger({ outcomes: ['failed', 'timeout'] }),
        scriptSettledEvent('timeout'),
      ),
    ).toBe(true);
  });

  test('matches a pinned statusKey only in that source column', () => {
    const trigger = scriptTrigger({ statusKey: 'doing' });
    expect(triggerMatches(trigger, scriptSettledEvent('completed', { statusKey: 'doing' }))).toBe(
      true,
    );
    expect(triggerMatches(trigger, scriptSettledEvent('completed', { statusKey: 'review' }))).toBe(
      false,
    );
    expect(triggerMatches(trigger, scriptSettledEvent('completed'))).toBe(false);
    expect(triggerMatches(scriptTrigger(), scriptSettledEvent('completed'))).toBe(true);
  });

  test('matches verdict filters and the no-verdict branch like run_settled', () => {
    const verdicts = scriptTrigger({ verdicts: ['approved'] });
    expect(triggerMatches(verdicts, scriptSettledEvent('completed', { verdict: 'approved' }))).toBe(
      true,
    );
    expect(triggerMatches(verdicts, scriptSettledEvent('completed', { verdict: 'rejected' }))).toBe(
      false,
    );
    expect(triggerMatches(verdicts, scriptSettledEvent('completed'))).toBe(false);
    expect(
      triggerMatches(verdicts, scriptSettledEvent('completed', { verdict: 'rejected' }), {
        ignoreVerdicts: true,
      }),
    ).toBe(true);

    const noVerdict = scriptTrigger({ noVerdict: true });
    expect(triggerMatches(noVerdict, scriptSettledEvent('completed'))).toBe(true);
    expect(
      triggerMatches(noVerdict, scriptSettledEvent('completed', { verdict: 'approved' })),
    ).toBe(false);
  });

  test('a script_settled event only matches script_settled triggers', () => {
    const runSettled = {
      type: 'run_settled' as const,
      outcomes: ['completed' as const],
    };
    expect(triggerMatches(runSettled, scriptSettledEvent('completed'))).toBe(false);
    expect(triggerMatches(scriptTrigger(), { type: 'run_settled', outcome: 'completed' })).toBe(
      false,
    );
  });
});

describe('runRules run_script actions', () => {
  test('collects script runs with defaults and metadata', () => {
    const outcome = runRules({
      rules: [
        rule({
          id: 'r-script',
          trigger: { type: 'status_entered', statusKey: 'a' },
          actions: [
            {
              type: 'run_script',
              step: 'lint',
              script: SCRIPT,
              verdicts: ['approved', 'rejected'],
              phase: 'effect',
              comment: 'on_failure',
            },
            {
              type: 'run_script',
              step: 'test',
              script: SCRIPT,
              phase: 'gate',
              comment: 'always',
            },
          ],
        }),
      ],
      event: { type: 'status_entered', statusKey: 'a' },
      issue: issue(),
      refs: defaultRefs,
    });
    expect(outcome.scriptRuns).toEqual([
      {
        ruleId: 'r-script',
        step: 'lint',
        script: SCRIPT,
        verdicts: ['approved', 'rejected'],
        phase: 'effect',
        comment: 'on_failure',
      },
      {
        ruleId: 'r-script',
        step: 'test',
        script: SCRIPT,
        verdicts: [],
        phase: 'gate',
        comment: 'always',
      },
    ]);
  });

  test('dedupes script runs by ruleId and step', () => {
    const outcome = runRules({
      rules: [
        rule({
          id: 'r-script',
          trigger: { type: 'status_entered', statusKey: 'a' },
          actions: [
            {
              type: 'run_script',
              step: 'lint',
              script: SCRIPT,
              phase: 'gate',
              comment: 'always',
            },
            {
              type: 'run_script',
              step: 'lint',
              script: SCRIPT,
              phase: 'effect',
              comment: 'never',
            },
          ],
        }),
      ],
      event: { type: 'status_entered', statusKey: 'a' },
      issue: issue(),
      refs: defaultRefs,
    });
    expect(outcome.scriptRuns).toHaveLength(1);
    expect(outcome.scriptRuns[0]?.phase).toBe('gate');
  });

  test('a script_settled rule runs its actions and reports its script run', () => {
    const outcome = runRules({
      rules: [
        rule({
          id: 'r-on-script',
          trigger: { type: 'script_settled', step: 'lint', outcomes: ['completed'] },
          actions: [
            {
              type: 'run_script',
              step: 'deploy',
              script: SCRIPT,
              phase: 'effect',
              comment: 'always',
            },
          ],
        }),
      ],
      event: scriptSettledEvent('completed'),
      issue: issue(),
      refs: defaultRefs,
    });
    expect(outcome.matchedRuleIds).toEqual(['r-on-script']);
    expect(outcome.scriptRuns.map((entry) => entry.step)).toEqual(['deploy']);

    const mismatch = runRules({
      rules: [
        rule({
          id: 'r-on-script',
          trigger: { type: 'script_settled', step: 'lint', outcomes: ['completed'] },
          actions: [
            {
              type: 'run_script',
              step: 'deploy',
              script: SCRIPT,
              phase: 'effect',
              comment: 'always',
            },
          ],
        }),
      ],
      event: scriptSettledEvent('completed', { step: 'test' }),
      issue: issue(),
      refs: defaultRefs,
    });
    expect(mismatch.matchedRuleIds).toEqual([]);
    expect(mismatch.scriptRuns).toEqual([]);
  });
});
