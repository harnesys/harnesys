import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { BoardRuleInput, GetIssueBoardResponse } from '@harnesys/contracts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import type { BoardRuleWrite } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { loadEditableBoard } from './board-guards.ts';
import { parseBoardRuleInput, validateBoardRuleReferences } from './board-rule-validation.ts';
import { toBoardPublic } from './issue-mappers.ts';
import type { WorkflowDefinitionLookupPort } from '../../domain/issue/workflow-board.port.ts';

export interface SaveBoardRuleRequest {
  orgId: string;
  boardId: string;
  ruleId?: string;
  principal?: Principal;
  actorUserId?: string | null;
  actorAgentId?: string | null;
  input: BoardRuleInput;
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
    private readonly workflows?: WorkflowDefinitionLookupPort,
  ) {}

  async execute(request: SaveBoardRuleRequest): Promise<GetIssueBoardResponse> {
    if (
      request.principal !== undefined &&
      !authorize(request.principal, 'desk.write', { orgId: request.orgId })
    ) {
      throw new ForbiddenException('desk.write capability is required');
    }
    const { orgId } = request;
    const input = parseBoardRuleInput(request.input);
    const board = await loadEditableBoard(this.boards, orgId, request.boardId);
    const createdByActorId = await this.actingActorId(orgId, request);
    await validateBoardRuleReferences(
      {
        labels: this.labels,
        agents: this.agents,
        actors: this.actors,
        departments: this.departments,
        profiles: this.profiles,
        ...(this.workflows === undefined ? {} : { workflows: this.workflows }),
      },
      orgId,
      new Set(board.statuses.map((status) => status.key)),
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
    const saved = await this.boards.saveRule(orgId, board.id, write);
    this.events.emit(orgId, { type: 'board', board: saved.board });
    return { board: toBoardPublic(saved.board) };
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
}
