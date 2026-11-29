import { Injectable } from '@harnesys/brix';
import type {
  AssignAgentAction,
  BoardRuleInput,
  GetIssueBoardResponse,
  RuleAction,
  RuleCondition,
  RuleTrigger,
} from '@harnesys/contracts';
import { BoardRuleInputSchema } from '@harnesys/contracts';
import type { z } from 'zod';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { LOCAL_EXECUTION_PROFILE_ID } from '../../domain/execution-profile/execution-profile.ts';
import { RuleValidationException } from '../../domain/issue/board.error.ts';
import type { BoardRuleWrite, IssueBoardRecord } from '../../domain/issue/board.ts';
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
  actorUserId?: string | null;
  input: BoardRuleInput;
}

@Injectable()
export class SaveBoardRuleUseCase {
  constructor(
    private readonly boards: IssueBoardRepositoryPort,
    private readonly labels: IssueLabelRepositoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly profiles: ExecutionProfilePort,
    private readonly events: IssueEventsPort,
  ) {}

  execute(request: SaveBoardRuleRequest): GetIssueBoardResponse {
    const { orgId } = request;
    const input = this.parseInput(request.input);
    const board = loadEditableBoard(this.boards, orgId, request.boardId);
    this.validateReferences(orgId, board, input);
    const write: BoardRuleWrite = {
      ...(request.ruleId !== undefined ? { id: request.ruleId } : {}),
      ...(input.name !== undefined ? { name: input.name } : {}),
      createdByUserId: request.actorUserId ?? null,
      trigger: input.trigger,
      conditions: input.conditions,
      guards: input.guards,
      actions: input.actions,
      position: input.position,
      enabled: input.enabled,
    };
    this.boards.saveRule(orgId, board.id, write);
    const updated = reloadBoardAndEmit(this.boards, this.events, orgId, board.id);
    return { board: toBoardPublic(updated) };
  }

  private validateReferences(orgId: string, board: IssueBoardRecord, input: BoardRuleInput): void {
    const statusKeys = new Set(board.statuses.map((status) => status.key));
    this.validateTrigger(statusKeys, input.trigger);
    this.validateRunSettledActions(input.trigger, input.actions);
    this.validateConditions(orgId, input.conditions);
    this.validateActions(orgId, statusKeys, input.actions);
  }

  private validateTrigger(statusKeys: Set<string>, trigger: RuleTrigger): void {
    if (trigger.type === 'status_entered' && !statusKeys.has(trigger.statusKey)) {
      throw new RuleValidationException(`unknown rule status: ${trigger.statusKey}`);
    }
  }

  private validateRunSettledActions(trigger: RuleTrigger, actions: RuleAction[]): void {
    if (trigger.type !== 'run_settled') {
      return;
    }
    if (actions.some((action) => action.type === 'assign_agent')) {
      throw new RuleValidationException('run_settled rules cannot assign an agent');
    }
  }

  private validateConditions(orgId: string, conditions: RuleCondition[]): void {
    for (const condition of conditions) {
      if (
        (condition.type === 'has_label' || condition.type === 'has_not_label') &&
        !this.labels.findById(orgId, condition.labelId)
      ) {
        throw new RuleValidationException(`unknown rule label: ${condition.labelId}`);
      }
    }
  }

  private validateActions(orgId: string, statusKeys: Set<string>, actions: RuleAction[]): void {
    for (const action of actions) {
      this.validateAction(orgId, statusKeys, action);
    }
  }

  private validateAction(orgId: string, statusKeys: Set<string>, action: RuleAction): void {
    if (action.type === 'assign_agent') {
      this.validateAgentAction(orgId, action);
      return;
    }
    if (action.type === 'wake_agent') {
      if (!this.agents.findById(orgId, action.agentId)) {
        throw new RuleValidationException(`unknown rule agent: ${action.agentId}`);
      }
      return;
    }
    if (action.type === 'set_status' && !statusKeys.has(action.statusKey)) {
      throw new RuleValidationException(`unknown rule status: ${action.statusKey}`);
    }
    if (
      (action.type === 'add_label' || action.type === 'remove_label') &&
      !this.labels.findById(orgId, action.labelId)
    ) {
      throw new RuleValidationException(`unknown rule label: ${action.labelId}`);
    }
  }

  private validateAgentAction(orgId: string, action: AssignAgentAction): void {
    if (!this.agents.findById(orgId, action.agentId)) {
      throw new RuleValidationException(`unknown rule agent: ${action.agentId}`);
    }
    const profileId = action.executionProfileId;
    if (profileId === undefined || profileId === LOCAL_EXECUTION_PROFILE_ID) {
      return;
    }
    if (!this.profiles.findById(orgId, profileId)) {
      throw new RuleValidationException(`unknown execution profile: ${profileId}`);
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
