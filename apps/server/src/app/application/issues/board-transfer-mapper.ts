import type {
  AssignAction,
  AssignmentTarget,
  BoardImportMapping,
  BoardRuleInput,
  BoardTransferReferences,
  RuleAction,
  RuleCondition,
  RuleGuard,
  RuleNotificationTarget,
  RuleNotifyAction,
} from '@harnesys/contracts';
import { LOCAL_EXECUTION_PROFILE_ID } from '../../domain/execution-profile/execution-profile.ts';
import { BoardImportValidationException } from '../../domain/issue/board.error.ts';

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

export interface RemappedWorkflowRef {
  workflowId: string;
  versionNumber?: number;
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

interface RemapContext {
  mapping: BoardImportMapping;
  labelIds: ReadonlyMap<string, string>;
  actorNames: Map<string, string>;
  agentNames: Map<string, string>;
  labelTitles: Map<string, string>;
  departmentNames: Map<string, string>;
  profileNames: Map<string, string>;
  workflows: ReadonlyMap<string, RemappedWorkflowRef>;
  workflowNames: ReadonlyMap<string, string>;
}

export function remapBoardRules(input: {
  rules: readonly BoardRuleInput[];
  references: BoardTransferReferences;
  mapping: BoardImportMapping;
  labelIds: ReadonlyMap<string, string>;
  workflows?: ReadonlyMap<string, RemappedWorkflowRef>;
  workflowNames?: ReadonlyMap<string, string>;
}): BoardRuleInput[] {
  const context: RemapContext = {
    mapping: input.mapping,
    labelIds: input.labelIds,
    workflows: input.workflows ?? new Map(),
    workflowNames: input.workflowNames ?? new Map(),
    actorNames: new Map(input.references.actors.map((ref) => [ref.id, ref.displayName])),
    agentNames: new Map(input.references.agents.map((ref) => [ref.id, ref.name])),
    labelTitles: new Map(input.references.labels.map((ref) => [ref.id, ref.title])),
    departmentNames: new Map(input.references.departments.map((ref) => [ref.id, ref.name])),
    profileNames: new Map(input.references.executionProfiles.map((ref) => [ref.id, ref.name])),
  };
  return input.rules.map((rule, index) => mapRule(context, rule, index));
}

function mapRule(context: RemapContext, rule: BoardRuleInput, index: number): BoardRuleInput {
  return {
    ...rule,
    conditions: rule.conditions.map((condition) => mapCondition(context, rule, index, condition)),
    guards: rule.guards.map((guard) => mapGuard(context, rule, index, guard)),
    actions: rule.actions.map((action) => mapAction(context, rule, index, action)),
  };
}

function fail(message: string): never {
  throw new BoardImportValidationException(message);
}

function ruleName(rule: BoardRuleInput, index: number): string {
  return rule.name !== undefined && rule.name.trim() !== '' ? `"${rule.name}"` : `#${index + 1}`;
}

function mapActor(context: RemapContext, rule: BoardRuleInput, index: number, id: string): string {
  const target = context.mapping.actors[id];
  if (target !== undefined) {
    return target;
  }
  return fail(
    `Rule ${ruleName(rule, index)} references actor "${context.actorNames.get(id) ?? id}" — map it to a person or agent before importing`,
  );
}

function mapAgent(context: RemapContext, rule: BoardRuleInput, index: number, id: string): string {
  const target = context.mapping.agents[id];
  if (target !== undefined) {
    return target;
  }
  return fail(
    `Rule ${ruleName(rule, index)} references agent "${context.agentNames.get(id) ?? id}" — map it to an agent before importing`,
  );
}

function mapLabel(context: RemapContext, rule: BoardRuleInput, index: number, id: string): string {
  const target = context.labelIds.get(id);
  if (target !== undefined) {
    return target;
  }
  return fail(
    `Rule ${ruleName(rule, index)} references label "${context.labelTitles.get(id) ?? id}" — choose a label mapping before importing`,
  );
}

function mapDepartment(
  context: RemapContext,
  rule: BoardRuleInput,
  index: number,
  id: string,
): string {
  const target = context.mapping.departments[id];
  if (target !== undefined) {
    return target;
  }
  return fail(
    `Rule ${ruleName(rule, index)} references unit "${context.departmentNames.get(id) ?? id}" — map it to an existing unit before importing`,
  );
}

function mapProfile(
  context: RemapContext,
  rule: BoardRuleInput,
  index: number,
  id: string,
): string {
  const target = context.mapping.executionProfiles[id];
  if (target !== undefined) {
    return target;
  }
  return fail(
    `Rule ${ruleName(rule, index)} references execution profile "${context.profileNames.get(id) ?? id}" — map it to a profile before importing`,
  );
}

function mapCondition(
  context: RemapContext,
  rule: BoardRuleInput,
  index: number,
  condition: RuleCondition,
): RuleCondition {
  if (condition.type === 'has_label' || condition.type === 'has_not_label') {
    return { ...condition, labelId: mapLabel(context, rule, index, condition.labelId) };
  }
  return condition;
}

function mapGuard(
  context: RemapContext,
  rule: BoardRuleInput,
  index: number,
  guard: RuleGuard,
): RuleGuard {
  if (guard.check.type === 'has_label' || guard.check.type === 'has_not_label') {
    return {
      ...guard,
      check: { ...guard.check, labelId: mapLabel(context, rule, index, guard.check.labelId) },
    };
  }
  return guard;
}

function mapAction(
  context: RemapContext,
  rule: BoardRuleInput,
  index: number,
  action: RuleAction,
): RuleAction {
  if (action.type === 'assign') {
    return mapAssignAction(context, rule, index, action);
  }
  if (action.type === 'notify') {
    return mapNotifyAction(context, rule, index, action);
  }
  if (action.type === 'add_label' || action.type === 'remove_label') {
    return { ...action, labelId: mapLabel(context, rule, index, action.labelId) };
  }
  if (action.type === 'wake_agent') {
    return { ...action, agentId: mapAgent(context, rule, index, action.agentId) };
  }
  if (action.type === 'redispatch' && action.agentId !== undefined) {
    return { ...action, agentId: mapAgent(context, rule, index, action.agentId) };
  }
  if (action.type === 'run_workflow') {
    return mapRunWorkflowAction(context, rule, index, action);
  }
  return action;
}

function mapRunWorkflowAction(
  context: RemapContext,
  rule: BoardRuleInput,
  index: number,
  action: Extract<RuleAction, { type: 'run_workflow' }>,
): RuleAction {
  const target = context.workflows.get(action.workflowId);
  if (target === undefined) {
    return fail(
      `Rule ${ruleName(rule, index)} references workflow "${context.workflowNames.get(action.workflowId) ?? action.workflowId}" — map it to an existing workflow or import an export with embedded workflow snapshots before importing`,
    );
  }
  const { workflowVersion: _sourceVersion, ...rest } = action;
  return {
    ...rest,
    workflowId: target.workflowId,
    ...(target.versionNumber === undefined ? {} : { workflowVersion: target.versionNumber }),
  };
}

function mapAssignTarget(
  context: RemapContext,
  rule: BoardRuleInput,
  index: number,
  target: AssignmentTarget,
): AssignmentTarget {
  if (target.kind === 'actor') {
    return { kind: 'actor', actorId: mapActor(context, rule, index, target.actorId) };
  }
  if (target.kind === 'department-lead') {
    return {
      kind: 'department-lead',
      departmentId: mapDepartment(context, rule, index, target.departmentId),
    };
  }
  return target;
}

function mapAssignAction(
  context: RemapContext,
  rule: BoardRuleInput,
  index: number,
  action: AssignAction,
): AssignAction {
  const target = mapAssignTarget(context, rule, index, action.target);
  if (
    action.executionProfileId === undefined ||
    action.executionProfileId === LOCAL_EXECUTION_PROFILE_ID
  ) {
    return { ...action, target };
  }
  return {
    ...action,
    target,
    executionProfileId: mapProfile(context, rule, index, action.executionProfileId),
  };
}

function mapNotifyAction(
  context: RemapContext,
  rule: BoardRuleInput,
  index: number,
  action: RuleNotifyAction,
): RuleNotifyAction {
  return {
    ...action,
    targets: action.targets.map((target) => mapNotifyTarget(context, rule, index, target)),
  };
}

function mapNotifyTarget(
  context: RemapContext,
  rule: BoardRuleInput,
  index: number,
  target: RuleNotificationTarget,
): RuleNotificationTarget {
  if (target.targetKind === 'actor') {
    return { ...target, actorId: mapActor(context, rule, index, target.actorId) };
  }
  if (target.targetKind === 'department-lead' || target.targetKind === 'department-members') {
    return { ...target, departmentId: mapDepartment(context, rule, index, target.departmentId) };
  }
  return target;
}
