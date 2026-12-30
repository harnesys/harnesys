import { ForbiddenException, Injectable } from '@harnesys/brix';
import type {
  ApprovalPublic,
  ApprovalContext as ContractApprovalContext,
  CreateApprovalBody,
} from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { ApprovalContext } from '../../domain/approval/approval.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { actorIdsOf, toApprovalPublic } from './approval.helpers.ts';
import { ApprovalRequestService } from './approval-request.service.ts';

export interface RequestApprovalRequest {
  orgId: string;
  body: CreateApprovalBody;
  principal: Principal;
}

@Injectable()
export class RequestApprovalUseCase {
  constructor(
    private readonly requests: ApprovalRequestService,
    private readonly actors: ActorDirectoryPort,
  ) {}

  async execute(request: RequestApprovalRequest): Promise<ApprovalPublic> {
    if (!authorize(request.principal, 'desk.write', { orgId: request.orgId })) {
      throw new ForbiddenException('desk.write capability is required');
    }
    const result = await this.requests.request(request.orgId, {
      runId: request.body.runId,
      agentId: request.body.agentId,
      threadId: request.body.threadId ?? null,
      interruptId: request.body.interruptId,
      kind: request.body.kind,
      question: request.body.question,
      options: request.body.options,
      context: contextFromBody(request.body.context),
    });
    const ids = new Set(actorIdsOf([result.approval]));
    const actors = await this.actors.listAll(request.orgId);
    const actorById = new Map<string, ActorRecord>(
      actors.filter((actor) => ids.has(actor.id)).map((actor) => [actor.id, actor]),
    );
    return toApprovalPublic(result.approval, actorById);
  }
}

function contextFromBody(raw: ContractApprovalContext | undefined): ApprovalContext {
  if (!raw) {
    return { source: 'manual' };
  }
  return {
    source: raw.source || 'manual',
    ...(raw.ops ? { ops: raw.ops } : {}),
    ...(raw.tool ? { tool: raw.tool } : {}),
    ...(raw.note ? { note: raw.note } : {}),
    ...(raw.override ? { override: raw.override } : {}),
    ...(raw.network ? { network: raw.network } : {}),
  };
}
