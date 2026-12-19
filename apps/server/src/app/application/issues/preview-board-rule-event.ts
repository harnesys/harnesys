import type { IssueVerdict, RuleTrigger, RunSettledOutcome } from '@harnesys/contracts';
import type { RuleEvent } from '../../domain/issue/rule-engine.ts';

export function previewRuleEvent(
  request: { rule?: { trigger: RuleTrigger }; outcome?: RunSettledOutcome; verdict?: IssueVerdict },
  targetStatusKey: string,
): RuleEvent | RuleEvent[] {
  if (request.rule !== undefined) {
    return ruleTriggerEvent(request.rule.trigger, targetStatusKey);
  }
  if (request.outcome !== undefined) {
    return {
      type: 'run_settled',
      outcome: request.outcome,
      statusKey: targetStatusKey,
      ...(request.verdict !== undefined ? { verdict: request.verdict } : {}),
    };
  }
  return { type: 'status_entered', statusKey: targetStatusKey };
}

function ruleTriggerEvent(trigger: RuleTrigger, targetStatusKey: string): RuleEvent | RuleEvent[] {
  if (trigger.type === 'run_settled') {
    const verdicts = trigger.verdicts ?? [undefined];
    return trigger.outcomes.flatMap((outcome) =>
      verdicts.map(
        (verdict) =>
          ({
            type: 'run_settled',
            outcome,
            statusKey: targetStatusKey,
            ...(verdict === undefined ? {} : { verdict }),
          }) as const,
      ),
    );
  }
  if (trigger.type === 'script_settled') {
    const verdicts = trigger.verdicts ?? [undefined];
    return trigger.outcomes.flatMap((outcome) =>
      verdicts.map(
        (verdict) =>
          ({
            type: 'script_settled',
            outcome,
            step: trigger.step,
            statusKey: targetStatusKey,
            ...(verdict === undefined ? {} : { verdict }),
          }) as const,
      ),
    );
  }
  if (trigger.type === 'issue_created') {
    return { type: 'issue_created' } as const;
  }
  return { type: 'status_entered', statusKey: trigger.statusKey } as const;
}
