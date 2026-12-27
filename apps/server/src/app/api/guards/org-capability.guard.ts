import {
  CanActivate,
  ForbiddenException,
  type GuardContext,
  Injectable,
  UnauthorizedException,
} from '@harnesys/brix';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Capability } from '../../domain/identity/capability.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { PRINCIPAL_CONTEXT_KEY } from './session.guard.ts';
import {
  ORG_ID_HEADER,
  ORG_SCOPE_MISMATCH_MESSAGE,
  orgScopeFromRequest,
} from './worker-desk-proxy.ts';

abstract class OrgCapabilityGuard extends CanActivate {
  protected abstract readonly capabilities: readonly Capability[];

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
    const allowed =
      orgId !== null &&
      this.capabilities.some((capability) => authorize(principal, capability, { orgId }));
    if (!allowed) {
      throw new ForbiddenException(`${this.capabilities[0]} capability is required`);
    }
    return true;
  }
}

@Injectable()
export class FleetReadGuard extends OrgCapabilityGuard {
  protected readonly capabilities = ['fleet.read'] as const;
}

@Injectable()
export class FleetManageGuard extends OrgCapabilityGuard {
  protected readonly capabilities = ['fleet.manage'] as const;
}

/** Issuing/listing/revoking worker invites is allowed with either fleet invite capability. */
@Injectable()
export class FleetInviteGuard extends OrgCapabilityGuard {
  protected readonly capabilities = ['fleet.invite', 'fleet.manage'] as const;
}

/** Relay promotion and other host-level ownership actions. */
@Injectable()
export class HostPromoteGuard extends OrgCapabilityGuard {
  protected readonly capabilities = ['host.promote'] as const;
}

@Injectable()
export class AgentManageGuard extends OrgCapabilityGuard {
  protected readonly capabilities = ['agent.manage'] as const;
}

@Injectable()
export class SecretReadGuard extends OrgCapabilityGuard {
  protected readonly capabilities = ['secret.read'] as const;
}

@Injectable()
export class SecretWriteGuard extends OrgCapabilityGuard {
  protected readonly capabilities = ['secret.write'] as const;
}

@Injectable()
export class SourceReadGuard extends OrgCapabilityGuard {
  protected readonly capabilities = ['source.read'] as const;
}

@Injectable()
export class SourceWriteGuard extends OrgCapabilityGuard {
  protected readonly capabilities = ['source.write'] as const;
}

@Injectable()
export class TerminalReadGuard extends OrgCapabilityGuard {
  protected readonly capabilities = ['terminal.open', 'terminal.open:ro'] as const;
}

@Injectable()
export class TerminalOpenGuard extends OrgCapabilityGuard {
  protected readonly capabilities = ['terminal.open'] as const;
}
