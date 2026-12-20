import type { BoardFlowWarning, BoardRule } from '@harnesys/contracts';

function ruleRef(ruleId: string, rules: BoardRule[]): string {
  const index = rules.findIndex((rule) => rule.id === ruleId);
  if (index === -1) {
    return 'removed rule';
  }
  return rules[index]?.name ?? `#${index + 1}`;
}

function ruleRefs(ruleIds: string[], rules: BoardRule[]): string {
  const ordered = [...ruleIds].sort((left, right) => {
    const leftIndex = rules.findIndex((rule) => rule.id === left);
    const rightIndex = rules.findIndex((rule) => rule.id === right);
    return (
      (leftIndex === -1 ? Number.MAX_SAFE_INTEGER : leftIndex) -
      (rightIndex === -1 ? Number.MAX_SAFE_INTEGER : rightIndex)
    );
  });
  return ordered.map((ruleId) => ruleRef(ruleId, rules)).join(', ');
}

function workflowDeadRefWarnings(rules: BoardRule[]): BoardFlowWarning[] {
  const runSteps = new Set<string>();
  for (const rule of rules) {
    for (const action of rule.actions) {
      if (action.type === 'run_workflow') {
        runSteps.add(action.step);
      }
    }
  }
  return rules.flatMap((rule): BoardFlowWarning[] => {
    if (!rule.enabled || rule.trigger.type !== 'workflow_settled') {
      return [];
    }
    const step = rule.trigger.step;
    if (runSteps.has(step)) {
      return [];
    }
    return [
      {
        kind: 'workflow-dead-ref' as const,
        message: `workflow_settled rule ${ruleRef(rule.id, rules)} (${rule.id}) waits for step "${step}", but no run_workflow action on this board runs that step; add a run_workflow action with step "${step}" or change the trigger`,
        ruleId: rule.id,
        step,
        workflowId: '00000000-0000-4000-8000-000000000000',
      },
    ];
  });
}

function workflowDuplicateStepWarnings(rules: BoardRule[]): BoardFlowWarning[] {
  const byStep = new Map<string, string[]>();
  for (const rule of rules) {
    if (!rule.enabled) {
      continue;
    }
    for (const action of rule.actions) {
      if (action.type !== 'run_workflow') {
        continue;
      }
      const ruleIds = byStep.get(action.step) ?? [];
      if (!ruleIds.includes(rule.id)) {
        ruleIds.push(rule.id);
      }
      byStep.set(action.step, ruleIds);
    }
  }
  return [...byStep].flatMap(([step, ruleIds]): BoardFlowWarning[] => {
    if (ruleIds.length < 2) {
      return [];
    }
    return [
      {
        kind: 'workflow-duplicate-step' as const,
        message: `step "${step}" is run by ${ruleIds.length} enabled rules (${ruleRefs(ruleIds, rules)}; ${ruleIds.join(', ')}); keep one enabled run_workflow rule per step or rename one step so the workflow runs once`,
        step,
        ruleIds,
      },
    ];
  });
}

function workflowMissingBranchWarnings(rules: BoardRule[]): BoardFlowWarning[] {
  const branchSteps = new Set<string>();
  for (const rule of rules) {
    if (rule.enabled && rule.trigger.type === 'workflow_settled') {
      branchSteps.add(rule.trigger.step);
    }
  }
  return rules.flatMap((rule): BoardFlowWarning[] => {
    if (!rule.enabled) {
      return [];
    }
    const seen = new Set<string>();
    return rule.actions.flatMap((action): BoardFlowWarning[] => {
      if (
        action.type !== 'run_workflow' ||
        (action.phase ?? 'gate') !== 'gate' ||
        seen.has(action.step) ||
        branchSteps.has(action.step)
      ) {
        return [];
      }
      seen.add(action.step);
      return [
        {
          kind: 'workflow-missing-branch' as const,
          message: `gate workflow step "${action.step}" run by rule ${ruleRef(rule.id, rules)} (${rule.id}) has no enabled workflow_settled branch; completion re-reconciles the card, but a failed, timed-out or cancelled gate will block it — add a workflow_settled rule for step "${action.step}" or change the phase`,
          ruleId: rule.id,
          step: action.step,
        },
      ];
    });
  });
}

export function workflowWarnings(rules: BoardRule[]): BoardFlowWarning[] {
  return [
    ...workflowDeadRefWarnings(rules),
    ...workflowDuplicateStepWarnings(rules),
    ...workflowMissingBranchWarnings(rules),
  ];
}
