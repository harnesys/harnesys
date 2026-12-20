import { describe, expect, test } from 'bun:test';
import type {
  WorkflowSettledOutcome,
  WorkflowSettledTrigger,
} from '@harnesys/contracts';
import { defaultRefs, issue, rule } from './rule-engine.fixtures.ts';
import { type RuleEvent, runRules, triggerMatches } from './rule-engine.ts';

const WORKFLOW_ID = '99999999-9999-4999-8999-999999999999';

function workflowEvent(
  outcome: WorkflowSettledOutcome,
  parts: { step?: string; statusKey?: string; verdict?: string } = {},
): RuleEvent {
  return {
    type: 'workflow_settled',
    outcome,
    step: parts.step ?? 'audit',
    ...(parts.statusKey === undefined ? {} : { statusKey: parts.statusKey }),
    ...(parts.verdict === undefined ? {} : { verdict: parts.verdict }),
  };
}

function workflowTrigger(parts: Partial<WorkflowSettledTrigger> = {}): WorkflowSettledTrigger {
  return {
    type: 'workflow_settled',
    step: 'audit',
    outcomes: ['completed'],
    ...parts,
  };
}

describe('triggerMatches workflow_settled', () => {
  test('requires the same step and a listed outcome', () => {
    expect(triggerMatches(workflowTrigger(), workflowEvent('completed'))).toBe(true);
    expect(triggerMatches(workflowTrigger(), workflowEvent('failed'))).toBe(false);
    expect(triggerMatches(workflowTrigger(), workflowEvent('completed', { step: 'test' }))).toBe(
      false,
    );
    expect(
      triggerMatches(
        workflowTrigger({ outcomes: ['failed', 'timeout'] }),
        workflowEvent('timeout'),
      ),
    ).toBe(true);
  });

  test('matches verdict filters and noVerdict like script_settled', () => {
    const verdicts = workflowTrigger({ verdicts: ['pass'] });
    expect(
      triggerMatches(verdicts, workflowEvent('completed', { verdict: 'pass' })),
    ).toBe(true);
    expect(
      triggerMatches(verdicts, workflowEvent('completed', { verdict: 'reject' })),
    ).toBe(false);
    expect(triggerMatches(verdicts, workflowEvent('completed'))).toBe(false);
    expect(triggerMatches(workflowTrigger({ noVerdict: true }), workflowEvent('completed'))).toBe(
      true,
    );
    expect(
      triggerMatches(
        workflowTrigger({ statusKey: 'review' }),
        workflowEvent('completed', { statusKey: 'review' }),
      ),
    ).toBe(true);
    expect(
      triggerMatches(
        workflowTrigger({ statusKey: 'review' }),
        workflowEvent('completed', { statusKey: 'doing' }),
      ),
    ).toBe(false);
  });

  test('workflow_settled is distinct from script_settled and run_settled', () => {
    expect(triggerMatches(workflowTrigger(), { type: 'status_entered', statusKey: 'a' })).toBe(
      false,
    );
    expect(
      triggerMatches(workflowTrigger(), {
        type: 'script_settled',
        outcome: 'completed',
        step: 'audit',
      }),
    ).toBe(false);
  });
});

describe('runRules run_workflow actions', () => {
  test('collects workflow runs with defaults, args and deduplicates same rule step', () => {
    const outcome = runRules({
      rules: [
        rule({
          id: 'r-workflow',
          trigger: { type: 'status_entered', statusKey: 'a' },
          actions: [
            {
              type: 'run_workflow',
              step: 'audit',
              workflowId: WORKFLOW_ID,
              workflowVersion: 2,
              args: { strict: true },
              verdicts: ['pass', 'reject'],
              phase: 'effect',
              comment: 'on_failure',
            },
            {
              type: 'run_workflow',
              step: 'audit',
              workflowId: WORKFLOW_ID,
              phase: 'gate',
              comment: 'always',
            },
            {
              type: 'run_workflow',
              step: 'deploy',
              workflowId: WORKFLOW_ID,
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
    expect(outcome.workflowRuns).toEqual([
      {
        ruleId: 'r-workflow',
        step: 'audit',
        workflowId: WORKFLOW_ID,
        workflowVersion: 2,
        args: { strict: true },
        verdicts: ['pass', 'reject'],
        phase: 'effect',
        comment: 'on_failure',
      },
      {
        ruleId: 'r-workflow',
        step: 'deploy',
        workflowId: WORKFLOW_ID,
        workflowVersion: undefined,
        args: undefined,
        verdicts: [],
        phase: 'gate',
        comment: 'always',
      },
    ]);
  });

  test('workflow_settled events collect no script runs', () => {
    const outcome = runRules({
      rules: [
        rule({
          id: 'r-branch',
          trigger: workflowTrigger({ outcomes: ['failed'] }),
          actions: [{ type: 'set_status', statusKey: 'b' }],
        }),
      ],
      event: workflowEvent('failed'),
      issue: issue(),
      refs: defaultRefs,
    });
    expect(outcome.workflowRuns).toEqual([]);
    expect(outcome.finalStatusKey).toBe('b');
    expect(outcome.matchedRuleIds).toEqual(['r-branch']);
  });
});
