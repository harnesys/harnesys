import { ForbiddenException, Injectable } from '@harnesys/brix';
import type {
  AssignAction,
  BoardRuleInput,
  GetIssueBoardResponse,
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
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { RuleValidationException } from '../../domain/issue/board.error.ts';
import type { BoardRuleWrite } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { reloadBoardAndEmit } from './board-events.ts';
import { loadEditableBoard } from './board-guards.ts';
import { toBoardPublic } from './issue-mappers.ts';

export interface SaveBoardRuleRequest {
  orgId: string;
  boardId: string;
  ruleId?: string;
  principal?: Principal;
  actorUserId?: string | null;
  actorAgentId?: string | null;
  input: BoardRuleInput;
}

interface RuleValidationContext {
  orgId: string;
  statusKeys: Set<string>;
  trigger: RuleTrigger;
}

@Injectable()
export class SaveBoardRuleUseCase {
  constructor(
    private readonly boards: IssueBoardRepositoryPort,
    private readonly labels: IssueLabelRepositoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly actors: ActorDirectoryPort,
    private readonly departments: DepartmentRegistryPort,
    private readonly profiles: ExecutionProfilePort,
    private readonly events: IssueEventsPort,
  ) {}

  async execute(request: SaveBoardRuleRequest): Promise<GetIssueBoardResponse> {
    if (
      request.principal !== undefined &&
      !authorize(request.principal, 'desk.write', { orgId: request.orgId })
    ) {
      throw new ForbiddenException('desk.write capability is required');
    }
    const { orgId } = request;
    const input = this.parseInput(request.input);
    const board = await loadEditableBoard(this.boards, orgId, request.boardId);
    const createdByActorId = await this.actingActorId(orgId, request);
    await this.validateReferences(
      {
        orgId,
        statusKeys: new Set(board.statuses.map((s) => s.key)),
        trigger: input.trigger,
      },
      input,
    );
    const write: BoardRuleWrite = {
      ...(request.ruleId !== undefined ? { id: request.ruleId } : {}),
      ...(input.name !== undefined ? { name: input.name } : {}),
      createdByUserId: request.actorUserId ?? null,
      createdByActorId,
      trigger: input.trigger,
      conditions: input.conditions,
      guards: input.guards,
      actions: input.actions,
      position: input.position,
      enabled: input.enabled,
    };
    await this.boards.saveRule(orgId, board.id, write);
    const updated = await reloadBoardAndEmit(this.boards, this.events, orgId, board.id);
    return { board: toBoardPublic(updated) };
  }

  private async actingActorId(
    orgId: string,
    request: SaveBoardRuleRequest,
  ): Promise<string | null> {
    if (request.actorAgentId !== undefined && request.actorAgentId !== null) {
      return (await this.actors.findByRef(orgId, 'agent', request.actorAgentId))?.id ?? null;
    }
    if (request.actorUserId !== undefined && request.actorUserId !== null) {
      return (await this.actors.findByRef(orgId, 'user', request.actorUserId))?.id ?? null;
    }
    return null;
  }

  private async validateReferences(
    context: RuleValidationContext,
    input: BoardRuleInput,
  ): Promise<void> {
    this.validateTrigger(context.statusKeys, input.trigger);
    await this.validateConditions(context.orgId, input.conditions);
    await this.validateActions(context, input.actions);
  }

  private validateTrigger(statusKeys: Set<string>, trigger: RuleTrigger): void {
    if (trigger.type === 'status_entered' && !statusKeys.has(trigger.statusKey)) {
      throw new RuleValidationException(`unknown rule status: ${trigger.statusKey}`);
    }
  }

  private async validateConditions(orgId: string, conditions: RuleCondition[]): Promise<void> {
    for (const condition of conditions) {
      if (
        (condition.type === 'has_label' || condition.type === 'has_not_label') &&
        !(await this.labels.findById(orgId, condition.labelId))
      ) {
        throw new RuleValidationException(`unknown rule label: ${condition.labelId}`);
      }
    }
  }

  private async validateActions(
    context: RuleValidationContext,
    actions: RuleAction[],
  ): Promise<void> {
    for (const action of actions) {
      await this.validateAction(context, action);
    }
  }

  private async validateAction(context: RuleValidationContext, action: RuleAction): Promise<void> {
    if (action.type === 'assign') {
      await this.validateAssignAction(context.orgId, action);
      return;
    }
    if (action.type === 'notify') {
      await this.validateNotifyAction(context.orgId, action);
      return;
    }
    if (action.type === 'wake_agent') {
      if (!(await this.agents.findById(context.orgId, action.agentId))) {
        throw new RuleValidationException(`unknown rule agent: ${action.agentId}`);
      }
      return;
    }
    if (action.type === 'redispatch') {
      await this.validateRedispatchAction(context, action);
      return;
    }
    if (action.type === 'set_status' && !context.statusKeys.has(action.statusKey)) {
      throw new RuleValidationException(`unknown rule status: ${action.statusKey}`);
    }
    if (
      (action.type === 'add_label' || action.type === 'remove_label') &&
      !(await this.labels.findById(context.orgId, action.labelId))
    ) {
      throw new RuleValidationException(`unknown rule label: ${action.labelId}`);
    }
  }

  private async validateRedispatchAction(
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
      !(await this.agents.findById(context.orgId, action.agentId))
    ) {
      throw new RuleValidationException(`unknown rule agent: ${action.agentId}`);
    }
  }

  private async validateAssignAction(orgId: string, action: AssignAction): Promise<void> {
    if (action.target.kind === 'actor') {
      await this.requireActiveActor(orgId, action.target.actorId);
    }
    if (action.target.kind === 'department-lead') {
      await this.requireDepartment(orgId, action.target.departmentId);
    }
    const profileId = action.executionProfileId;
    if (profileId === undefined || profileId === LOCAL_EXECUTION_PROFILE_ID) {
      return;
    }
    if (!(await this.profiles.findById(orgId, profileId))) {
      throw new RuleValidationException(`unknown execution profile: ${profileId}`);
    }
  }

  private async validateNotifyAction(orgId: string, action: RuleNotifyAction): Promise<void> {
    for (const target of action.targets) {
      await this.validateNotifyTarget(orgId, target);
    }
  }

  private async validateNotifyTarget(orgId: string, target: RuleNotificationTarget): Promise<void> {
    if (target.targetKind === 'actor') {
      await this.requireActiveActor(orgId, target.actorId);
      return;
    }
    if (target.targetKind === 'department-lead' || target.targetKind === 'department-members') {
      await this.requireDepartment(orgId, target.departmentId);
    }
  }

  private async requireActiveActor(orgId: string, actorId: string): Promise<void> {
    const actor = await this.actors.findById(orgId, actorId);
    if (actor === null) {
      throw new RuleValidationException(`unknown rule actor: ${actorId}; pick an active teammate`);
    }
    if (actor.status !== 'active') {
      throw new RuleValidationException(
        `rule actor ${actor.displayName} is ${actor.status}; pick an active teammate`,
      );
    }
    if (actor.kind === 'agent') {
      const agent = await this.agents.findById(orgId, actor.refId);
      if (agent === undefined || agent.status !== 'active') {
        throw new RuleValidationException(
          `rule agent ${actor.displayName} is not active; pick an active teammate`,
        );
      }
    }
  }

  private async requireDepartment(orgId: string, departmentId: string): Promise<void> {
    if (!(await this.departments.findById(orgId, departmentId))) {
      throw new RuleValidationException(
        `unknown rule unit: ${departmentId}; pick an existing unit`,
      );
    }
  }

  private parseInput(raw: BoardRuleInput): BoardRuleInput {
    const parsed = BoardRuleInputSchema.safeParse(raw);
    if (parsed.success) {
      return parsed.data;
    }
    throw new RuleValidationException(describeRuleInputIssues(parsed.error.issues));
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
  '; labelId must be a label id from label_list (or a label created with label_create), exact label titles work in issue_update but rules take ids';
