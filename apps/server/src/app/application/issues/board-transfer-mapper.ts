import type {
  AssignAction,
  BoardRuleInput,
  RuleAction,
  RuleCondition,
  RuleGuard,
  RuleNotificationTarget,
} from '@harnesys/contracts';
import { LOCAL_EXECUTION_PROFILE_ID } from '../../domain/execution-profile/execution-profile.ts';

export interface BoardRuleReferenceIds {
  actors: string[];
  agents: string[];
  labels: string[];
  departments: string[];
  executionProfiles: string[];
}

export function collectBoardRuleWorkflowIds(rules: readonly BoardRuleInput[]): string[] {
  const ids = new Set<string>();
  for (const rule of rules) {
    for (const action of rule.actions) {
      if (action.type === 'run_workflow') {
        ids.add(action.workflowId);
      }
    }
  }
  return [...ids].sort();
}

interface ReferenceSets {
  actors: Set<string>;
  agents: Set<string>;
  labels: Set<string>;
  departments: Set<string>;
  executionProfiles: Set<string>;
}

export function collectBoardRuleReferenceIds(
  rules: readonly BoardRuleInput[],
): BoardRuleReferenceIds {
  const sets: ReferenceSets = {
    actors: new Set(),
    agents: new Set(),
    labels: new Set(),
    departments: new Set(),
    executionProfiles: new Set(),
  };
  for (const rule of rules) {
    collectRuleReferences(sets, rule);
  }
  return {
    actors: [...sets.actors].sort(),
    agents: [...sets.agents].sort(),
    labels: [...sets.labels].sort(),
    departments: [...sets.departments].sort(),
    executionProfiles: [...sets.executionProfiles].sort(),
  };
}

function collectRuleReferences(sets: ReferenceSets, rule: BoardRuleInput): void {
  for (const condition of rule.conditions) {
    collectConditionReferences(sets, condition);
  }
  for (const guard of rule.guards) {
    collectGuardReferences(sets, guard);
  }
  for (const action of rule.actions) {
    collectActionReferences(sets, action);
  }
}

function collectConditionReferences(sets: ReferenceSets, condition: RuleCondition): void {
  if (condition.type === 'has_label' || condition.type === 'has_not_label') {
    sets.labels.add(condition.labelId);
  }
}

function collectGuardReferences(sets: ReferenceSets, guard: RuleGuard): void {
  if (guard.check.type === 'has_label' || guard.check.type === 'has_not_label') {
    sets.labels.add(guard.check.labelId);
  }
}

function collectActionReferences(sets: ReferenceSets, action: RuleAction): void {
  if (action.type === 'assign') {
    collectAssignReferences(sets, action);
  } else if (action.type === 'notify') {
    for (const target of action.targets) {
      collectNotificationTargetReferences(sets, target);
    }
  } else if (action.type === 'add_label' || action.type === 'remove_label') {
    sets.labels.add(action.labelId);
  } else if (action.type === 'wake_agent') {
    sets.agents.add(action.agentId);
  } else if (action.type === 'redispatch' && action.agentId !== undefined) {
    sets.agents.add(action.agentId);
  }
}

function collectAssignReferences(sets: ReferenceSets, action: AssignAction): void {
  const target = action.target;
  if (target.kind === 'actor') {
    sets.actors.add(target.actorId);
  } else if (target.kind === 'department-lead') {
    sets.departments.add(target.departmentId);
  }
  const profileId = action.executionProfileId;
  if (profileId !== undefined && profileId !== LOCAL_EXECUTION_PROFILE_ID) {
    sets.executionProfiles.add(profileId);
  }
}

function collectNotificationTargetReferences(
  sets: ReferenceSets,
  target: RuleNotificationTarget,
): void {
  if (target.targetKind === 'actor') {
    sets.actors.add(target.actorId);
  } else if (
    target.targetKind === 'department-lead' ||
    target.targetKind === 'department-members'
  ) {
    sets.departments.add(target.departmentId);
  }
}

export { type RemappedWorkflowRef, remapBoardRules } from './board-transfer-remap.ts';
