import { Injectable } from '@harnesys/brix';
import type { ApprovalPublic } from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import {
  ApprovalForbidden,
  ApprovalNotFoundException,
} from '../../domain/approval/approval.error.ts';
import type { ActingActor, ApprovalRecord } from '../../domain/approval/approval.ts';
import { ApprovalAuthorityPort } from '../../domain/approval/approval-authority.port.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import { actorIdsOf, toApprovalPublic } from './approval.helpers.ts';

export interface SetApprovalArchiveRequest {
  orgId: string;
  approvalId: string;
  archived: boolean;
  acting: ActingActor;
}

@Injectable()
export class SetApprovalArchiveUseCase {
  constructor(
    private readonly store: ApprovalStorePort,
    private readonly authority: ApprovalAuthorityPort,
  ) {}

  async execute(request: SetApprovalArchiveRequest): Promise<ApprovalPublic> {
    const snapshot = await this.authority.snapshot(request.orgId);
    const actor = await this.authority.actorOf(request.orgId, request.acting);
    if (actor === null) {
      throw new ApprovalForbidden(
        'A user session with an actor record is required to archive approvals',
      );
    }
    const row = await this.store.get(request.orgId, request.approvalId);
    if (row === null) {
      throw new ApprovalNotFoundException(request.approvalId);
    }
    if (!this.authority.canDecideWith(snapshot, actor, row)) {
      throw new ApprovalForbidden('Only eligible approvers can archive this approval', {
        approvalId: row.id,
      });
    }
    const updated = await this.store.setArchived(
      request.orgId,
      request.approvalId,
      request.archived,
    );
    if (updated === null) {
      throw new ApprovalNotFoundException(request.approvalId);
    }
    const actorById = actorsOf(snapshot.actors, [updated]);
    return toApprovalPublic(updated, actorById);
  }
}

function actorsOf(
  actors: readonly ActorRecord[],
  rows: readonly ApprovalRecord[],
): Map<string, ActorRecord> {
  const ids = new Set(actorIdsOf(rows));
  return new Map(actors.filter((actor) => ids.has(actor.id)).map((actor) => [actor.id, actor]));
}
