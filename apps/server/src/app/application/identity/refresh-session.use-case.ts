import { randomUUID } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import {
  SessionExpiredException,
  SessionReuseException,
  SessionRotationLostException,
} from '../../domain/identity/identity.error.ts';
import { IdentityAudit } from '../../domain/identity/identity-audit.port.ts';
import { IdentityTransactionPort } from '../../domain/identity/identity-transaction.port.ts';
import { type SessionRecord, SessionStore } from '../../domain/identity/session-store.port.ts';
import { ActorDirectory } from '../actors/actor-directory.ts';
import { hashToken } from './hash-token.ts';
import { identityAuditRow } from './identity-audit-row.ts';
import { mintOpaqueToken } from './mint-token.ts';
import { ACCESS_TTL_SEC, isoAt, REFRESH_IDLE_SEC, type SessionTokens } from './session-tokens.ts';

export interface RefreshSessionInput {
  refreshToken: string;
  now?: string;
}

interface RotatedRefresh {
  kind: 'rotated';
  tokens: SessionTokens;
  userId: string;
  orgId: string;
}

interface ReusedRefresh {
  kind: 'reuse';
}

interface ExpiredRefresh {
  kind: 'expired';
}

type RefreshOutcome = RotatedRefresh | ReusedRefresh | ExpiredRefresh;

@Injectable()
export class RefreshSessionUseCase {
  constructor(
    private readonly sessions: SessionStore,
    private readonly audit: IdentityAudit,
    private readonly transactions: IdentityTransactionPort,
    private readonly actorDirectory: ActorDirectory,
  ) {}

  async execute(input: RefreshSessionInput): Promise<SessionTokens> {
    const now = input.now ?? new Date().toISOString();
    const outcome = await this.transactions.run(() => this.refresh(input.refreshToken, now));
    if (outcome.kind === 'reuse') {
      throw new SessionReuseException();
    }
    if (outcome.kind === 'expired') {
      throw new SessionExpiredException();
    }
    await this.actorDirectory.afterSessionCreated(outcome.userId, outcome.orgId);
    return outcome.tokens;
  }

  private async refresh(refreshToken: string, now: string): Promise<RefreshOutcome> {
    const nowMs = Date.parse(now);
    const refreshHash = await hashToken(refreshToken);
    const consumed = await this.sessions.findConsumedRefresh(refreshHash);
    if (consumed) {
      await this.revokeReuse(consumed.familyId, now);
      return { kind: 'reuse' };
    }
    const session = await this.sessions.findByRefreshHash(refreshHash);
    if (!session) {
      return { kind: 'expired' };
    }
    if (!this.isAlive(session, nowMs)) {
      return { kind: 'expired' };
    }
    const accessToken = mintOpaqueToken();
    const nextRefreshToken = mintOpaqueToken();
    try {
      await this.sessions.rotate(
        {
          id: randomUUID(),
          familyId: session.familyId,
          userId: session.userId,
          orgId: session.orgId,
          refreshHash: await hashToken(nextRefreshToken),
          accessHash: await hashToken(accessToken),
          lastUsedAt: now,
          expiresAt: isoAt(nowMs + REFRESH_IDLE_SEC * 1000),
          absoluteExpiresAt: session.absoluteExpiresAt,
        },
        refreshHash,
      );
    } catch (error) {
      if (!(error instanceof SessionRotationLostException)) {
        throw error;
      }
      const lost = await this.sessions.findConsumedRefresh(refreshHash);
      if (!lost) {
        return { kind: 'expired' };
      }
      await this.revokeReuse(lost.familyId, now);
      return { kind: 'reuse' };
    }
    await this.audit.append(
      identityAuditRow(now, {
        actorKind: 'user',
        actorId: session.userId,
        action: 'refresh',
        result: 'ok',
        reason: null,
      }),
    );
    return {
      kind: 'rotated',
      tokens: {
        accessToken,
        accessExpiresAt: isoAt(nowMs + ACCESS_TTL_SEC * 1000),
        refreshToken: nextRefreshToken,
        refreshExpiresAt: session.absoluteExpiresAt,
      },
      userId: session.userId,
      orgId: session.orgId,
    };
  }

  private async revokeReuse(familyId: string, now: string): Promise<void> {
    await this.sessions.revokeFamily(familyId, now, 'reuse');
    await this.audit.append(
      identityAuditRow(now, {
        actorKind: 'anonymous',
        actorId: familyId,
        action: 'reuse_revoked',
        result: 'family_revoked',
        reason: 'refresh token reuse',
      }),
    );
  }

  private isAlive(session: SessionRecord, nowMs: number): boolean {
    if (session.revokedAt) {
      return false;
    }
    if (Date.parse(session.lastUsedAt) + REFRESH_IDLE_SEC * 1000 < nowMs) {
      return false;
    }
    return Date.parse(session.absoluteExpiresAt) >= nowMs;
  }
}
