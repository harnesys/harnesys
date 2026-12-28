import {
  CanActivate,
  ForbiddenException,
  type GuardContext,
  Injectable,
  UnauthorizedException,
} from '@harnesys/brix';
import type { Principal } from '../../domain/identity/principal.ts';
import { PRINCIPAL_CONTEXT_KEY } from './session.guard.ts';

@Injectable()
export class HostAdminGuard extends CanActivate {
  canActivate(ctx: GuardContext): boolean {
    const principal = ctx.get<Principal>(PRINCIPAL_CONTEXT_KEY);
    if (principal?.kind !== 'user') {
      throw new UnauthorizedException('No session principal resolved');
    }
    if (principal.isHostAdmin !== true) {
      throw new ForbiddenException('Host admin role required');
    }
    return true;
  }
}
