import type {
  AssignAction,
  BoardRuleInput,
  RuleAction,
  RuleCondition,
  RuleNotificationTarget,
  RuleNotifyAction,
  RuleTrigger,
} from '@harnesys/contracts';
import { BoardRuleInputSchema } from '@harnesys/contracts';
import type { z } from 'zod';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { LOCAL_EXECUTION_PROFILE_ID } from '../../domain/execution-profile/execution-profile.ts';
import { RuleValidationException } from '../../domain/issue/board.error.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { unknownRuleStatusRef } from '../../domain/issue/rule-status-refs.ts';
import type { WorkflowDefinitionLookupPort } from '../../domain/issue/workflow-board.port.ts';
import { validateRunWorkflowAction } from './board-rule-workflow-actions.ts';

export interface BoardRuleValidationPorts {
  labels: IssueLabelRepositoryPort;
  agents: AgentRegistryPort;
  actors: ActorDirectoryPort;
  departments: DepartmentRegistryPort;
  profiles: ExecutionProfilePort;
  workflows?: WorkflowDefinitionLookupPort | undefined;
}

export interface RuleValidationContext {
  orgId: string;
  statusKeys: Set<string>;
  trigger: RuleTrigger;
}

export function parseBoardRuleInput(raw: BoardRuleInput): BoardRuleInput {
  const parsed = BoardRuleInputSchema.safeParse(raw);
  if (parsed.success) {
    return parsed.data;
  }
  throw new RuleValidationException(describeRuleInputIssues(parsed.error.issues));
}

export async function validateBoardRuleReferences(
  ports: BoardRuleValidationPorts,
  orgId: string,
  statusKeys: Set<string>,
  input: BoardRuleInput,
): Promise<void> {
  const context: RuleValidationContext = {
    orgId,
    statusKeys,
    trigger: input.trigger,
  };
  validateStatusRefs(statusKeys, input);
  validateRunScriptSteps(input.actions);
  validateWorkflowSteps(input.actions);
  await validateConditions(ports.labels, orgId, input.conditions);
  await validateActions(ports, context, input.actions);
}

function validateRunScriptSteps(actions: RuleAction[]): void {
  const steps = new Set<string>();
  for (const action of actions) {
    if (action.type !== 'run_script') {
      continue;
    }
    if (steps.has(action.step)) {
      throw new RuleValidationException(
        `rule declares run_script step "${action.step}" more than once; each step runs at most once per rule — rename one of the run_script actions or combine them`,
      );
    }
    steps.add(action.step);
  }
}

function validateWorkflowSteps(actions: RuleAction[]): void {
  const steps = new Set<string>();
  const scriptSteps = new Set<string>(
    actions.flatMap((action) => (action.type === 'run_script' ? [action.step] : [])),
  );
  for (const action of actions) {
    if (action.type !== 'run_workflow') {
      continue;
    }
    if (steps.has(action.step)) {
      throw new RuleValidationException(
        `rule declares run_workflow step "${action.step}" more than once; each step runs at most once per rule — rename one of the run_workflow actions or combine them`,
      );
    }
    if (scriptSteps.has(action.step)) {
      throw new RuleValidationException(
        `rule declares step "${action.step}" for both run_script and run_workflow; rename one step`,
      );
    }
    steps.add(action.step);
  }
}

function validateStatusRefs(statusKeys: Set<string>, input: BoardRuleInput): void {
  const unknown = unknownRuleStatusRef(statusKeys, input);
  if (unknown !== null) {
    throw new RuleValidationException(`unknown rule status: ${unknown.statusKey}`);
  }
}

async function validateConditions(
  labels: IssueLabelRepositoryPort,
  orgId: string,
  conditions: RuleCondition[],
): Promise<void> {
  for (const condition of conditions) {
    if (
      (condition.type === 'has_label' || condition.type === 'has_not_label') &&
      !(await labels.findById(orgId, condition.labelId))
    ) {
      throw new RuleValidationException(`unknown rule label: ${condition.labelId}`);
    }
  }
}

async function validateActions(
  ports: BoardRuleValidationPorts,
  context: RuleValidationContext,
  actions: RuleAction[],
): Promise<void> {
  for (const action of actions) {
    await validateAction(ports, context, action);
  }
}

async function validateAction(
  ports: BoardRuleValidationPorts,
  context: RuleValidationContext,
  action: RuleAction,
): Promise<void> {
  if (action.type === 'assign') {
    await validateAssignAction(ports, context.orgId, action);
    return;
  }
  if (action.type === 'notify') {
    await validateNotifyAction(ports, context.orgId, action);
    return;
  }
  if (action.type === 'wake_agent') {
    if (!(await ports.agents.findById(context.orgId, action.agentId))) {
      throw new RuleValidationException(`unknown rule agent: ${action.agentId}`);
    }
    return;
  }
  if (action.type === 'redispatch') {
    await validateRedispatchAction(ports, context, action);
    return;
  }
  if (action.type === 'run_workflow') {
    await validateRunWorkflowAction(ports, context, action);
    return;
  }
  if (
    (action.type === 'add_label' || action.type === 'remove_label') &&
    !(await ports.labels.findById(context.orgId, action.labelId))
  ) {
    throw new RuleValidationException(`unknown rule label: ${action.labelId}`);
  }
}

async function validateRedispatchAction(
  ports: BoardRuleValidationPorts,
  context: RuleValidationContext,
  action: Extract<RuleAction, { type: 'redispatch' }>,
): Promise<void> {
  if (context.trigger.type !== 'run_settled') {
    throw new RuleValidationException(
      `redispatch actions only run on run_settled rules; trigger ${context.trigger.type} needs assign to start a run, or switch the trigger to run_settled`,
    );
  }
  if (
    action.agentId !== undefined &&
    !(await ports.agents.findById(context.orgId, action.agentId))
  ) {
    throw new RuleValidationException(`unknown rule agent: ${action.agentId}`);
  }
}

async function validateAssignAction(
  ports: BoardRuleValidationPorts,
  orgId: string,
  action: AssignAction,
): Promise<void> {
  if (action.target.kind === 'actor') {
    await requireActiveActor(ports, orgId, action.target.actorId);
  }
  if (action.target.kind === 'department-lead') {
    await requireDepartment(ports, orgId, action.target.departmentId);
  }
  const profileId = action.executionProfileId;
  if (profileId === undefined || profileId === LOCAL_EXECUTION_PROFILE_ID) {
    return;
  }
  if (!(await ports.profiles.findById(orgId, profileId))) {
    throw new RuleValidationException(`unknown execution profile: ${profileId}`);
  }
}

async function validateNotifyAction(
  ports: BoardRuleValidationPorts,
  orgId: string,
  action: RuleNotifyAction,
): Promise<void> {
  for (const target of action.targets) {
    await validateNotifyTarget(ports, orgId, target);
  }
}

async function validateNotifyTarget(
  ports: BoardRuleValidationPorts,
  orgId: string,
  target: RuleNotificationTarget,
): Promise<void> {
  if (target.targetKind === 'actor') {
    await requireActiveActor(ports, orgId, target.actorId);
    return;
  }
  if (target.targetKind === 'department-lead' || target.targetKind === 'department-members') {
    await requireDepartment(ports, orgId, target.departmentId);
  }
}

async function requireActiveActor(
  ports: BoardRuleValidationPorts,
  orgId: string,
  actorId: string,
): Promise<void> {
  const actor = await ports.actors.findById(orgId, actorId);
  if (actor === null) {
    throw new RuleValidationException(
      `unknown rule actor: ${actorId}; assign and notify targets use an actor id from org_directory (not agentId; pass includeDelegates:true for helper agents), then pick an active teammate`,
    );
  }
  if (actor.status !== 'active') {
    throw new RuleValidationException(
      `rule actor ${actor.displayName} is ${actor.status}; pick an active teammate`,
    );
  }
  if (actor.kind === 'agent') {
    const agent = await ports.agents.findById(orgId, actor.refId);
    if (agent === undefined || agent.status !== 'active') {
      throw new RuleValidationException(
        `rule agent ${actor.displayName} is not active; pick an active teammate`,
      );
    }
  }
}

async function requireDepartment(
  ports: BoardRuleValidationPorts,
  orgId: string,
  departmentId: string,
): Promise<void> {
  if (!(await ports.departments.findById(orgId, departmentId))) {
    throw new RuleValidationException(`unknown rule unit: ${departmentId}; pick an existing unit`);
  }
}

function describeRuleInputIssues(issues: z.core.$ZodIssue[]): string {
  const parts = issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.map(String).join('.') : 'input';
    const value = typeof issue.input === 'string' ? ` ("${issue.input}")` : '';
    const hint = path.endsWith('labelId') ? LABEL_ID_HINT : '';
    return `${path}${value}: ${issue.message}${hint}`;
  });
  return `invalid rule input — ${parts.join('; ')}`;
}

const LABEL_ID_HINT =
  '; labelId must be a label id from label action "list" (or created with label action "create"), exact label titles work in issue_update but rules take ids';
