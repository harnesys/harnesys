import type {
  IssueVerdict,
  RuleTrigger,
  RunSettledOutcome,
  WorkflowOutcome,
} from '@harnesys/contracts';
import type { RuleEvent } from '../../domain/issue/rule-engine.ts';

export function previewRuleEvent(
  request: {
    rule?: { trigger: RuleTrigger };
    outcome?: RunSettledOutcome;
    verdict?: IssueVerdict;
    workflowOutcome?: WorkflowOutcome;
    workflowVerdict?: IssueVerdict;
    workflowStep?: string;
  },
  targetStatusKey: string,
): RuleEvent | RuleEvent[] {
  if (request.rule !== undefined) {
    return ruleTriggerEvent(request.rule.trigger, targetStatusKey);
  }
  if (request.workflowOutcome !== undefined) {
    return {
      type: 'workflow_settled',
      outcome: request.workflowOutcome,
      step: request.workflowStep ?? '',
      statusKey: targetStatusKey,
      ...(request.workflowVerdict !== undefined ? { verdict: request.workflowVerdict } : {}),
    };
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
  if (trigger.type === 'workflow_settled') {
    const verdicts = trigger.verdicts ?? [undefined];
    return trigger.outcomes.flatMap((outcome) =>
      verdicts.map(
        (verdict) =>
          ({
            type: 'workflow_settled',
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
