import { Injectable } from '@harnesys/brix';
import type { ApprovalPublic } from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import {
  ApprovalForbidden,
  ApprovalNotFoundException,
} from '../../domain/approval/approval.error.ts';
import type { ActingActor } from '../../domain/approval/approval.ts';
import { ApprovalAuthorityPort } from '../../domain/approval/approval-authority.port.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import { actorIdsOf, toApprovalPublic } from './approval.helpers.ts';

export interface GetApprovalRequest {
  orgId: string;
  approvalId: string;
  acting: ActingActor;
}

@Injectable()
export class GetApprovalUseCase {
  constructor(
    private readonly store: ApprovalStorePort,
    private readonly authority: ApprovalAuthorityPort,
  ) {}

  async execute(request: GetApprovalRequest): Promise<ApprovalPublic> {
    const snapshot = await this.authority.snapshot(request.orgId);
    const actor = await this.authority.actorOf(request.orgId, request.acting);
    if (actor === null) {
      throw new ApprovalForbidden(
        'A user session with an actor record is required to read approvals',
      );
    }
    const row = await this.store.get(request.orgId, request.approvalId);
    if (row === null) {
      throw new ApprovalNotFoundException(request.approvalId);
    }
    if (!this.authority.canDecideWith(snapshot, actor, row)) {
      throw new ApprovalForbidden('Only eligible approvers can read this approval', {
        approvalId: row.id,
      });
    }
    const ids = new Set(actorIdsOf([row]));
    const actorById = new Map<string, ActorRecord>(
      snapshot.actors
        .filter((candidate) => ids.has(candidate.id))
        .map((candidate) => [candidate.id, candidate]),
    );
    return toApprovalPublic(row, actorById);
  }
}
