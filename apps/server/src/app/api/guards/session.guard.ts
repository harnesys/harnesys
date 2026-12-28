import {
  CanActivate,
  createParamDecorator,
  ForbiddenException,
  type GuardContext,
  Injectable,
  setRequestContextActor,
  UnauthorizedException,
} from '@harnesys/brix';
import { PAIR_TOKEN_HEADER } from '../../application/fleet/pair-bootstrap-token.service.ts';
import { hashToken } from '../../application/identity/hash-token.ts';
import { ACCESS_TTL_SEC } from '../../application/identity/session-tokens.ts';
import { SessionExpiredException } from '../../domain/identity/identity.error.ts';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import { type Principal } from '../../domain/identity/principal.ts';
import { type SessionRecord, SessionStore } from '../../domain/identity/session-store.port.ts';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import {
  extractBearerToken,
  ORG_ID_HEADER,
  ORG_SCOPE_MISMATCH_MESSAGE,
  orgScopeFromRequest,
} from './worker-desk-proxy.ts';

export const PRINCIPAL_CONTEXT_KEY = 'identity:principal';
export const TICKET_HEADER_NAME = 'X-Harnesys-Ticket';

interface TicketRoutePattern {
  method: string;
  pattern: RegExp;
  credential: 'ticket' | 'key';
}

const LOCAL_OPS_TICKET_ROUTES: readonly TicketRoutePattern[] = [
  { method: 'POST', pattern: /^\/api\/orgs\/[^/]+\/browse-dirs$/, credential: 'ticket' },
  {
    method: 'GET',
    pattern: /^\/api\/orgs\/[^/]+\/backup\/sources$/,
    credential: 'ticket',
  },
  {
    method: 'PATCH',
    pattern: /^\/api\/orgs\/[^/]+\/backup\/sources$/,
    credential: 'ticket',
  },
  { method: 'POST', pattern: /^\/api\/host\/system-skills\/[^/]+\/restore$/, credential: 'ticket' },
  { method: 'POST', pattern: /^\/api\/orgs\/[^/]+\/sources$/, credential: 'ticket' },
  {
    method: 'POST',
    pattern: /^\/api\/orgs\/[^/]+\/workspace\/ensure$/,
    credential: 'ticket',
  },
  {
    method: 'POST',
    pattern: /^\/api\/orgs\/[^/]+\/sources\/[^/]+\/prepare$/,
    credential: 'ticket',
  },
  {
    method: 'GET',
    pattern: /^\/api\/orgs\/[^/]+\/sources\/destination-default$/,
    credential: 'ticket',
  },
  {
    method: 'POST',
    pattern: /^\/api\/orgs\/[^/]+\/sources\/[^/]+\/relocate$/,
    credential: 'ticket',
  },
  {
    method: 'POST',
    pattern: /^\/api\/orgs\/[^/]+\/sources\/[^/]+\/worktrees\/preview$/,
    credential: 'ticket',
  },
  {
    method: 'POST',
    pattern: /^\/api\/orgs\/[^/]+\/sources\/[^/]+\/worktrees\/[^/]+\/switch$/,
    credential: 'ticket',
  },
  {
    method: 'DELETE',
    pattern: /^\/api\/orgs\/[^/]+\/sources\/[^/]+$/,
    credential: 'ticket',
  },
  {
    method: 'GET',
    pattern: /^\/api\/orgs\/[^/]+\/sources\/[^/]+\/git-credential$/,
    credential: 'key',
  },
];

export function localOpsCredentialParam(pathname: string, method: string): 'ticket' | 'key' | null {
  const route = LOCAL_OPS_TICKET_ROUTES.find(
    (route) => route.method === method && route.pattern.test(pathname),
  );
  return route?.credential ?? null;
}

export function hasTicketCredential(request: Request): boolean {
  const url = new URL(request.url);
  return request.headers.has(TICKET_HEADER_NAME) || url.searchParams.has('ticket');
}

export function hasLocalOpsCredential(request: Request, credential: 'ticket' | 'key'): boolean {
  if (credential === 'ticket') {
    return hasTicketCredential(request);
  }
  return new URL(request.url).searchParams.has('key');
}

export const SessionPrincipal = createParamDecorator((_data, paramContext) => {
  const stored = paramContext.context.get(PRINCIPAL_CONTEXT_KEY);
  if (!isUserPrincipal(stored)) {
    throw new UnauthorizedException('No session principal resolved');
  }
  return stored;
});

export function sessionPrincipalOf(context: { get(key: string): unknown }): Principal | null {
  const stored = context.get(PRINCIPAL_CONTEXT_KEY);
  return isUserPrincipal(stored) ? stored : null;
}

const PAIR_BOOTSTRAP_ROUTE = { method: 'POST', pathname: '/api/discovery/pair' } as const;

export function hasPairBootstrapCredential(request: Request, pathname: string): boolean {
  return (
    request.method === PAIR_BOOTSTRAP_ROUTE.method &&
    pathname === PAIR_BOOTSTRAP_ROUTE.pathname &&
    (request.headers.get(PAIR_TOKEN_HEADER)?.trim() ?? '') !== ''
  );
}

@Injectable()
export class SessionGuard extends CanActivate {
  constructor(
    private readonly sessions: SessionStore,
    private readonly memberships: MembershipRepository,
    private readonly users: UserRepository,
  ) {
    super();
  }

  async canActivate(ctx: GuardContext): Promise<boolean> {
    const url = new URL(ctx.request.url);
    const scope = orgScopeFromRequest(url, ctx.request.headers.get(ORG_ID_HEADER));
    const accessToken = extractBearerToken(ctx.request.headers.get('Authorization'));
    if (!accessToken) {
      return this.allowUnauthenticatedCredential(ctx.request, url.pathname, scope.mismatch);
    }
    const session = await this.sessions.findByAccessHash(await hashToken(accessToken));
    if (!isAlive(session)) {
      throw new SessionExpiredException();
    }
    if (scope.mismatch) {
      throw new ForbiddenException(ORG_SCOPE_MISMATCH_MESSAGE);
    }
    const principal = await this.resolvePrincipal(session, scope.orgId ?? '');
    ctx.set(PRINCIPAL_CONTEXT_KEY, principal);
    setRequestContextActor({
      userId: session.userId,
      orgId: principal.orgId || undefined,
    });
    return true;
  }

  private allowUnauthenticatedCredential(
    request: Request,
    pathname: string,
    scopeMismatch: boolean,
  ): boolean {
    const credential = localOpsCredentialParam(pathname, request.method);
    if (credential !== null && hasLocalOpsCredential(request, credential)) {
      if (scopeMismatch) {
        throw new ForbiddenException(ORG_SCOPE_MISMATCH_MESSAGE);
      }
      return true;
    }
    if (hasPairBootstrapCredential(request, pathname)) {
      return true;
    }
    throw new SessionExpiredException();
  }

  private async resolvePrincipal(session: SessionRecord, orgId: string): Promise<Principal> {
    const user = await this.users.findById(session.userId);
    if (!user) {
      throw new SessionExpiredException();
    }
    const membership = orgId
      ? await this.memberships.findByUserAndOrg(session.userId, orgId)
      : null;
    const isHostAdmin = user.isHostAdmin === true;
    const membershipCapabilities = (membership ? membership.capabilities : []).filter(
      (capability) => capability !== 'host.promote',
    );
    const capabilities = isHostAdmin
      ? [...membershipCapabilities, 'host.promote']
      : membershipCapabilities;
    return {
      kind: 'user',
      userId: session.userId,
      orgId,
      capabilities,
      isHostAdmin,
    };
  }
}

function isUserPrincipal(value: unknown): value is Principal {
  return (
    typeof value === 'object' && value !== null && (value as Partial<Principal>).kind === 'user'
  );
}

function isAlive(session: SessionRecord | null): session is SessionRecord {
  if (!session || session.revokedAt) {
    return false;
  }
  const nowMs = Date.now();
  // Sessions are rotated on refresh; lastUsedAt is the issue time of the stored
  // access token, so the reported 10-minute access TTL is enforced here too.
  return (
    Date.parse(session.expiresAt) >= nowMs &&
    Date.parse(session.absoluteExpiresAt) >= nowMs &&
    Date.parse(session.lastUsedAt) + ACCESS_TTL_SEC * 1000 >= nowMs
  );
}
