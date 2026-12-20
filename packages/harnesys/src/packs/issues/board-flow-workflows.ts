import type {
  BoardFlowWorkflow,
  BoardFlowWorkflowBranch,
  BoardRule,
  RuleTrigger,
} from '@harnesys/contracts';
import { assignTargetOf } from './board-flow-edges.ts';

function triggerStatusKey(trigger: RuleTrigger): string | null {
  if (
    trigger.type === 'status_entered' ||
    trigger.type === 'run_settled' ||
    trigger.type === 'script_settled' ||
    trigger.type === 'workflow_settled'
  ) {
    return trigger.statusKey ?? null;
  }
  return null;
}

function branchesOf(rules: BoardRule[], step: string): BoardFlowWorkflowBranch[] {
  return rules.flatMap((rule): BoardFlowWorkflowBranch[] => {
    if (rule.trigger.type !== 'workflow_settled' || rule.trigger.step !== step) {
      return [];
    }
    const target = rule.actions.find((action) => action.type === 'set_status');
    return [
      {
        ruleId: rule.id,
        enabled: rule.enabled,
        outcomes: rule.trigger.outcomes,
        verdicts: rule.trigger.verdicts ?? null,
        noVerdict: rule.trigger.noVerdict === true,
        fromStatusKey: rule.trigger.statusKey ?? null,
        toStatusKey: target?.type === 'set_status' ? target.statusKey : null,
        assignTarget: assignTargetOf(rule.actions),
      },
    ];
  });
}

export function workflowsOf(rules: BoardRule[]): BoardFlowWorkflow[] {
  return rules.flatMap((rule) =>
    rule.actions.flatMap((action): BoardFlowWorkflow[] => {
      if (action.type !== 'run_workflow') {
        return [];
      }
      return [
        {
          step: action.step,
          ruleId: rule.id,
          enabled: rule.enabled,
          phase: action.phase ?? 'gate',
          workflowId: action.workflowId,
          workflowVersion: action.workflowVersion ?? null,
          verdicts: [...(action.verdicts ?? [])],
          statusKey: triggerStatusKey(rule.trigger),
          branches: branchesOf(rules, action.step),
        },
      ];
    }),
  );
}
