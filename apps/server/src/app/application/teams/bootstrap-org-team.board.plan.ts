import type {
  BoardRuleInput,
  BoardStatus,
  PresetBoardRule,
  PresetRuleAction,
  RuleAction,
  TeamBootstrapBody,
} from '@harnesys/contracts';
import type { DepartmentRecord } from '../../domain/department/department.ts';
import { validateStatuses } from '../../domain/issue/board-validation.ts';
import { TeamValidationException } from '../../domain/teams/team.error.ts';
import type { TeamBootstrapPlanBoard } from './bootstrap-org-team.plan.ts';
import { assertUnitRef, type TeamBootstrapUnitIndex } from './bootstrap-org-team.unit-index.ts';

export function boardStatusKeys(statuses: readonly BoardStatus[]): ReadonlySet<string> {
  return new Set(statuses.map((status) => status.key));
}

export function planBoard(
  body: TeamBootstrapBody,
  agentKeys: ReadonlySet<string>,
  index: TeamBootstrapUnitIndex,
): TeamBootstrapPlanBoard {
  const statuses = body.board.statuses.map((status) => ({ ...status }));
  const issues = validateStatuses(statuses);
  if (issues.length > 0) {
    throw new TeamValidationException(
      `invalid board statuses: ${issues.map((issue) => issue.code).join(', ')}`,
    );
  }
  assertUnitRef(body.board.unit, 'board unit', index);
  const statusKeys = boardStatusKeys(statuses);
  for (const rule of body.board.rules) {
    validateRule(rule, statusKeys, agentKeys, index.existingById);
  }
  return {
    name: body.board.name,
    ...(body.board.description !== undefined ? { description: body.board.description } : {}),
    ...(body.board.icon !== undefined ? { icon: body.board.icon } : {}),
    ...(body.board.color !== undefined ? { color: body.board.color } : {}),
    unit: body.board.unit ?? null,
    statuses,
    rules: body.board.rules,
  };
}

function validateRule(
  rule: PresetBoardRule,
  statusKeys: ReadonlySet<string>,
  agentKeys: ReadonlySet<string>,
  existingById: ReadonlyMap<string, DepartmentRecord>,
): void {
  if (rule.trigger.type === 'status_entered') {
    requireStatus(statusKeys, rule.trigger.statusKey, 'board rule trigger');
  }
  for (const action of rule.actions) {
    validateRuleAction(action, statusKeys, agentKeys, existingById);
  }
}

function validateRuleAction(
  action: PresetRuleAction,
  statusKeys: ReadonlySet<string>,
  agentKeys: ReadonlySet<string>,
  existingById: ReadonlyMap<string, DepartmentRecord>,
): void {
  if (action.type === 'assign_role' || action.type === 'assign_agent') {
    if (!agentKeys.has(action.roleKey)) {
      throw new TeamValidationException(
        `board rule references unknown agent key "${action.roleKey}"`,
      );
    }
    return;
  }
  if (action.type === 'set_status') {
    requireStatus(statusKeys, action.statusKey, 'board rule');
    return;
  }
  if (action.type === 'notify') {
    for (const target of action.targets) {
      if (target.targetKind === 'department-lead' || target.targetKind === 'department-members') {
        requireExistingUnit(existingById, target.departmentId, 'board rule');
      }
    }
  }
}

function requireStatus(statusKeys: ReadonlySet<string>, statusKey: string, field: string): void {
  if (!statusKeys.has(statusKey)) {
    throw new TeamValidationException(`${field} references unknown status "${statusKey}"`);
  }
}

function requireExistingUnit(
  existingById: ReadonlyMap<string, DepartmentRecord>,
  departmentId: string,
  field: string,
): void {
  if (!existingById.has(departmentId)) {
    throw new TeamValidationException(`${field} references unknown unit ${departmentId}`);
  }
}

export function ruleInputFor(
  rule: PresetBoardRule,
  actorIdByAgentKey: ReadonlyMap<string, string>,
  index: number,
): BoardRuleInput {
  return {
    trigger: rule.trigger,
    conditions: rule.conditions,
    guards: [],
    actions: rule.actions.map((action) => toRuleAction(action, actorIdByAgentKey)),
    position: rule.position ?? index,
    enabled: rule.enabled,
  };
}

function toRuleAction(
  action: PresetRuleAction,
  actorIdByAgentKey: ReadonlyMap<string, string>,
): RuleAction {
  if (action.type === 'assign_role' || action.type === 'assign_agent') {
    const actorId = actorIdByAgentKey.get(action.roleKey);
    if (actorId === undefined) {
      throw new TeamValidationException(`board rule references unknown agent "${action.roleKey}"`);
    }
    return {
      type: 'assign',
      target: { kind: 'actor', actorId },
      ...(action.executionProfileId !== undefined
        ? { executionProfileId: action.executionProfileId }
        : {}),
    };
  }
  if (action.type === 'notify_owner') {
    return {
      type: 'notify',
      targets: [{ targetKind: 'org-role', role: 'owner' }],
      text: action.text,
    };
  }
  return action;
}
