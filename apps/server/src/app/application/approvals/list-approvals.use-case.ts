import { Injectable } from '@harnesys/brix';
import type { ListApprovalsQuery, ListApprovalsResponse } from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import { ApprovalForbidden } from '../../domain/approval/approval.error.ts';
import {
  type ActingActor,
  APPROVAL_LIST_DEFAULT_LIMIT,
  type ApprovalRecord,
} from '../../domain/approval/approval.ts';
import { ApprovalAuthorityPort } from '../../domain/approval/approval-authority.port.ts';
import { actorIdsOf, toApprovalPublic } from './approval.helpers.ts';
import { EligibleApprovalsReader } from './eligible-approvals.reader.ts';

export interface ListApprovalsRequest {
  orgId: string;
  query?: ListApprovalsQuery;
  acting: ActingActor;
}

@Injectable()
export class ListApprovalsUseCase {
  constructor(
    private readonly eligible: EligibleApprovalsReader,
    private readonly authority: ApprovalAuthorityPort,
  ) {}

  async execute(request: ListApprovalsRequest): Promise<ListApprovalsResponse> {
    const snapshot = await this.authority.snapshot(request.orgId);
    const actor = await this.authority.actorOf(request.orgId, request.acting);
    if (actor === null) {
      throw new ApprovalForbidden(
        'A user session with an actor record is required to list approvals',
      );
    }
    const rows = await this.eligible.list({
      orgId: request.orgId,
      snapshot,
      actor,
      filter: {
        ...(request.query?.status === undefined ? {} : { status: request.query.status }),
        ...(request.query?.includeArchived === 'true' ? { includeArchived: true } : {}),
      },
      limit: request.query?.limit ?? APPROVAL_LIST_DEFAULT_LIMIT,
    });
    const actorById = actorsOf(snapshot.actors, rows);
    return { items: rows.map((row) => toApprovalPublic(row, actorById)) };
  }
}

function actorsOf(
  actors: readonly ActorRecord[],
  rows: readonly ApprovalRecord[],
): Map<string, ActorRecord> {
  const ids = new Set(actorIdsOf(rows));
  return new Map(actors.filter((actor) => ids.has(actor.id)).map((actor) => [actor.id, actor]));
}
