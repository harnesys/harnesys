import { BusinessRuleException, ForbiddenException, Injectable } from '@harnesys/brix';
import type { BoardWatchdogSetBody, EscalationPolicySummary } from '@harnesys/contracts';
import { EscalationInvalidStep } from '../../domain/escalation/escalation.error.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { toEscalationPolicySummary } from './escalation-mappers.ts';
import { EscalationPolicyService } from './escalation-policy.service.ts';

export interface SetBoardWatchdogRequest {
  orgId: string;
  boardId: string;
  principal?: Principal;
  actorAgentId?: string | null;
  policyId?: string;
  body: BoardWatchdogSetBody;
}

@Injectable()
export class SetBoardWatchdogUseCase {
  constructor(
    private readonly policyService: EscalationPolicyService,
    private readonly boards: IssueBoardRepositoryPort,
  ) {}

  async execute(request: SetBoardWatchdogRequest): Promise<EscalationPolicySummary> {
    if (
      request.principal !== undefined &&
      !authorize(request.principal, 'desk.write', { orgId: request.orgId })
    ) {
      throw new ForbiddenException('desk.write capability is required');
    }
    await this.assertStatusesExist(request.orgId, request.boardId, request.body.statuses);
    if (request.policyId !== undefined) {
      return await this.update(request, request.policyId);
    }
    const record = await this.policyService.create(request.orgId, {
      name: request.body.name ?? `Board watchdog: ${request.body.statuses.join(', ')}`,
      departmentId: null,
      boardId: request.boardId,
      event: 'issue.status_aged',
      statuses: request.body.statuses,
      enabled: request.body.enabled,
      steps: request.body.steps,
    });
    return toEscalationPolicySummary(record);
  }

  private async assertStatusesExist(
    orgId: string,
    boardId: string,
    statuses: string[],
  ): Promise<void> {
    const board = await this.boards.findById(orgId, boardId);
    if (board === undefined) {
      throw new EscalationInvalidStep(
        `Board not found: ${boardId}; board_watchdog_set requires an existing board`,
        { boardId },
      );
    }
    const known = board.statuses.map((status) => status.key);
    const knownSet = new Set(known);
    const unknown = statuses.filter((status) => !knownSet.has(status));
    if (unknown.length > 0) {
      throw new EscalationInvalidStep(
        `Unknown board status on ${boardId}: ${unknown.join(', ')}; available statuses: ${known.join(', ')}`,
        { boardId, unknownStatuses: unknown, availableStatuses: known },
      );
    }
  }

  private async update(
    request: SetBoardWatchdogRequest,
    policyId: string,
  ): Promise<EscalationPolicySummary> {
    const current = await this.policyService.requirePolicy(request.orgId, policyId);
    if (current.event !== 'issue.status_aged' || (current.boardId ?? null) !== request.boardId) {
      throw new BusinessRuleException(
        `Policy ${current.id} is not the issue.status_aged watchdog of board ${request.boardId}; board_watchdog_set can only edit the status_aged policy of its own board`,
        { policyId: current.id, boardId: request.boardId, event: current.event },
      );
    }
    const record = await this.policyService.update(request.orgId, current.id, {
      ...(request.body.name === undefined ? {} : { name: request.body.name }),
      statuses: request.body.statuses,
      enabled: request.body.enabled,
      steps: request.body.steps,
    });
    return toEscalationPolicySummary(record);
  }
}
