import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { OrgAuditListQuery, OrgAuditPage } from '../../domain/fleet/org-audit.port.ts';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import { type Principal } from '../../domain/identity/principal.ts';

export const AUDIT_READ_CAPABILITY = 'member.read';
export const AUDIT_DEFAULT_LIMIT = 50;
export const AUDIT_MAX_LIMIT = 200;

export interface ListOrgAuditInput extends OrgAuditListQuery {
  principal: Principal;
  orgId: string;
}

@Injectable()
export class ListOrgAuditUseCase {
  constructor(private readonly audit: OrgAudit) {}

  async execute(input: ListOrgAuditInput): Promise<OrgAuditPage> {
    if (!authorize(input.principal, AUDIT_READ_CAPABILITY, { orgId: input.orgId })) {
      throw new ForbiddenException(`${AUDIT_READ_CAPABILITY} capability is required`);
    }
    const query: OrgAuditListQuery = {
      limit: Math.min(Math.max(1, input.limit), AUDIT_MAX_LIMIT),
      offset: Math.max(0, input.offset),
      from: input.from,
      to: input.to,
      action: input.action,
      actorKind: input.actorKind,
      result: input.result,
      actorId: input.actorId,
      q: input.q,
    };
    return this.audit.list(input.orgId, query);
  }
}
