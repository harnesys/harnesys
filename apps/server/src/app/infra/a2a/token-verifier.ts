import { Injectable } from '@harnesys/brix';
import type { Principal } from '../../domain/identity/principal.ts';
import { type A2ATokenRecord, A2ATokenStore } from './token-store.ts';
import { A2AAuthError } from './types.ts';

export interface A2ARequestAuth {
  token: A2ATokenRecord;
  orgId: string;
  agentId: string;
  principal: Principal;
}

function bearerTokenOf(authorization: string | null): string | null {
  if (!authorization?.startsWith('Bearer ')) {
    return null;
  }
  const token = authorization.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

@Injectable()
export class A2ATokenVerifier {
  constructor(private readonly tokens: A2ATokenStore) {}

  async verify(input: {
    authorization: string | null;
    orgId: string;
    agentId: string;
  }): Promise<A2ARequestAuth> {
    const bearer = bearerTokenOf(input.authorization);
    if (bearer === null) {
      throw new A2AAuthError(
        401,
        'MISSING_BEARER_TOKEN',
        'Authorization: Bearer <token> is required',
      );
    }
    let token: A2ATokenRecord | null;
    try {
      token = await this.tokens.findActiveByToken(input.orgId, bearer);
    } catch {
      token = null;
    }
    if (token === null) {
      throw new A2AAuthError(401, 'INVALID_TOKEN', 'A2A bearer token is invalid or revoked');
    }
    if (token.orgId !== input.orgId || token.agentId !== input.agentId) {
      throw new A2AAuthError(401, 'INVALID_TOKEN', 'A2A bearer token is not valid for this agent');
    }
    const principal: Principal = {
      kind: 'user',
      userId: token.subjectUserId,
      orgId: token.orgId,
      capabilities: [...token.capabilities],
      isHostAdmin: false,
    };
    return {
      token,
      orgId: token.orgId,
      agentId: token.agentId,
      principal,
    };
  }
}

export function assertA2ACapability(
  auth: A2ARequestAuth,
  capability: 'desk.read' | 'desk.write',
): void {
  if (!auth.token.capabilities.includes(capability)) {
    throw new A2AAuthError(
      403,
      'INSUFFICIENT_CAPABILITY',
      `A2A token requires the ${capability} capability`,
    );
  }
}
