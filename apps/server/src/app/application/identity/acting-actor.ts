import { ForbiddenException } from '@harnesys/brix';
import type { ActingActor } from '../../domain/approval/approval.ts';
import type { Principal } from '../../domain/identity/principal.ts';

export function userActingActor(principal: Principal): ActingActor {
  if (principal.kind !== 'user') {
    throw new ForbiddenException('A user session is required to act on approvals');
  }
  return { kind: 'user', refId: principal.userId };
}
