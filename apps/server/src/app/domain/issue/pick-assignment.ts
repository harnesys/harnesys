import type { ActorKind, AssignAction, AssignmentTarget } from '@harnesys/contracts';
import type { BoardRuleRecord } from './board.ts';
import {
  type EngineIssue,
  type EngineRefs,
  evaluateConditions,
  orderRules,
  type RuleEvent,
  triggerMatches,
} from './rule-engine.ts';

export interface PickedAssignment {
  target: AssignmentTarget;
  actorId: string;
  actorKind: ActorKind;
  agentId: string | null;
  executionProfileId: string | null;
  ruleId: string;
  createdByActorId: string | null;
  createdByUserId: string | null;
}

export interface PickAssignmentInput {
  rules: BoardRuleRecord[];
  issue: EngineIssue;
  refs: EngineRefs;
}

export function pickAssignment(input: PickAssignmentInput): PickedAssignment | null {
  const event: RuleEvent = { type: 'status_entered', statusKey: input.issue.statusKey };
  const { active } = orderRules(input.rules);
  for (const rule of active) {
    const picked = pickFromRule(rule, event, input);
    if (picked !== undefined) {
      return picked;
    }
  }
  return null;
}

function pickFromRule(
  rule: BoardRuleRecord,
  event: RuleEvent,
  input: PickAssignmentInput,
): PickedAssignment | null | undefined {
  if (!ruleMatches(rule, event, input)) {
    return undefined;
  }
  for (const action of rule.actions) {
    if (action.type === 'unassign') {
      return null;
    }
    if (action.type === 'assign') {
      const picked = pickedAssignment(rule, action, input);
      if (picked !== null) {
        return picked;
      }
    }
  }
  return rule.actions.some((action) => action.type === 'stop') ? null : undefined;
}

function ruleMatches(rule: BoardRuleRecord, event: RuleEvent, input: PickAssignmentInput): boolean {
  return (
    triggerMatches(rule.trigger, event) &&
    evaluateConditions(rule.conditions, input.issue, input.refs, rule.id) === 'matched'
  );
}

function pickedAssignment(
  rule: BoardRuleRecord,
  action: AssignAction,
  input: PickAssignmentInput,
): PickedAssignment | null {
  const resolved = input.refs.resolveAssignTarget(action.target, input.issue.assigneeActorId);
  if (resolved.actor === null) {
    return null;
  }
  return {
    target: action.target,
    actorId: resolved.actor.id,
    actorKind: resolved.actor.kind,
    agentId: resolved.actor.kind === 'agent' ? resolved.actor.refId : null,
    executionProfileId: action.executionProfileId ?? null,
    ruleId: rule.id,
    createdByActorId: input.refs.authorActorId(rule),
    createdByUserId: rule.createdByUserId,
  };
}
