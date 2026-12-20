import {
  CanActivate,
  ForbiddenException,
  type GuardContext,
  Injectable,
  UnauthorizedException,
} from '@harnesys/brix';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { PRINCIPAL_CONTEXT_KEY } from './session.guard.ts';
import {
  ORG_ID_HEADER,
  ORG_SCOPE_MISMATCH_MESSAGE,
  orgScopeFromRequest,
} from './worker-desk-proxy.ts';

abstract class DeskAccessGuard extends CanActivate {
  protected abstract readonly capability: 'desk.read' | 'desk.write';

  canActivate(ctx: GuardContext): boolean {
    const principal = ctx.get<Principal>(PRINCIPAL_CONTEXT_KEY);
    if (principal?.kind !== 'user') {
      throw new UnauthorizedException('No session principal resolved');
    }
    const scope = orgScopeFromRequest(
      new URL(ctx.request.url),
      ctx.request.headers.get(ORG_ID_HEADER),
    );
    if (scope.mismatch) {
      throw new ForbiddenException(ORG_SCOPE_MISMATCH_MESSAGE);
    }
    const orgId = scope.orgId;
    if (!orgId || !authorize(principal, this.capability, { orgId })) {
      throw new ForbiddenException(`${this.capability} capability is required`);
    }
    return true;
  }
}

@Injectable()
export class DeskReadGuard extends DeskAccessGuard {
  protected readonly capability = 'desk.read' as const;
}

@Injectable()
export class DeskWriteGuard extends DeskAccessGuard {
  protected readonly capability = 'desk.write' as const;
}
