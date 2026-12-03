import { ForbiddenException } from '@harnesys/brix';
import type { Principal } from '../../domain/identity/principal.ts';

export interface MembershipAuditActor {
  kind: 'user' | 'node' | 'agent';
  id: string;
}

export interface MembershipAuditActorInput {
  principal?: Principal;
  actorAgentId?: string | null;
}

export function membershipAuditActor(input: MembershipAuditActorInput): MembershipAuditActor {
  if (input.principal?.kind === 'user') {
    return { kind: 'user', id: input.principal.userId };
  }
  if (input.principal?.kind === 'node') {
    return { kind: 'node', id: input.principal.nodeId };
  }
  if (input.actorAgentId !== undefined && input.actorAgentId !== null) {
    return { kind: 'agent', id: input.actorAgentId };
  }
  throw new ForbiddenException('An acting person or agent is required for this change');
}
