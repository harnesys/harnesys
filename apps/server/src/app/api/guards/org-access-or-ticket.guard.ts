import {
  CanActivate,
  ForbiddenException,
  type GuardContext,
  Injectable,
  UnauthorizedException,
} from '@harnesys/brix';
import { OrgIdRequiredException } from '../../domain/fleet/fleet.error.ts';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import {
  hasLocalOpsCredential,
  localOpsCredentialParam,
  PRINCIPAL_CONTEXT_KEY,
} from './session.guard.ts';
import {
  ORG_ID_HEADER,
  ORG_SCOPE_MISMATCH_MESSAGE,
  orgScopeFromRequest,
} from './worker-desk-proxy.ts';

/**
 * Membership check for controllers that mix session routes with local-ops
 * ticket/key routes. A user session must belong to the requested org; a
 * local-ops credential is accepted only on the fixed SessionGuard allowlist
 * and controllers still verify/consume the ticket or key themselves.
 */
@Injectable()
export class OrgAccessOrTicketGuard extends CanActivate {
  constructor(private readonly memberships: MembershipRepository) {
    super();
  }

  async canActivate(ctx: GuardContext): Promise<boolean> {
    const url = new URL(ctx.request.url);
    const scope = orgScopeFromRequest(url, ctx.request.headers.get(ORG_ID_HEADER));
    if (scope.mismatch) {
      throw new ForbiddenException(ORG_SCOPE_MISMATCH_MESSAGE);
    }
    const principal = ctx.get<Principal>(PRINCIPAL_CONTEXT_KEY);
    if (principal?.kind === 'user') {
      const orgId = scope.orgId;
      if (!orgId) {
        throw new OrgIdRequiredException();
      }
      if (principal.orgId === orgId && principal.hasMembership !== undefined) {
        if (!principal.hasMembership) {
          throw new ForbiddenException('No membership for the requested organization');
        }
        return true;
      }
      if (!(await this.memberships.findByUserAndOrg(principal.userId, orgId))) {
        throw new ForbiddenException('No membership for the requested organization');
      }
      return true;
    }
    const credential = localOpsCredentialParam(url.pathname, ctx.request.method);
    if (credential !== null && hasLocalOpsCredential(ctx.request, credential)) {
      return true;
    }
    throw new UnauthorizedException('No session principal resolved');
  }
}
