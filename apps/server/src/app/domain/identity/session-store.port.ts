export interface SessionRecord {
  id: string;
  familyId: string;
  userId: string;
  orgId: string;
  refreshHash: string;
  accessHash: string;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  absoluteExpiresAt: string;
  revokedAt: string | null;
  revokedReason: string | null;
}

export interface CreateFamilyInput {
  id: string;
  familyId: string;
  userId: string;
  orgId: string;
  refreshHash: string;
  accessHash: string;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  absoluteExpiresAt: string;
}

export interface RotatedSessionInput {
  id: string;
  familyId: string;
  userId: string;
  orgId: string;
  refreshHash: string;
  accessHash: string;
  lastUsedAt: string;
  expiresAt: string;
  absoluteExpiresAt: string;
}

export interface ConsumedRefreshRecord {
  refreshHash: string;
  familyId: string;
  consumedAt: string;
}

export interface ActiveUserSessionRow {
  familyId: string;
  userId: string;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  absoluteExpiresAt: string;
}

export interface ActiveAuthContext {
  session: SessionRecord;
  userIsHostAdmin: boolean;
  membershipCapabilities: string[] | null;
}

export abstract class SessionStore {
  abstract createFamily(input: CreateFamilyInput): Promise<void>;
  abstract rotate(session: RotatedSessionInput, oldRefreshHash: string): Promise<void>;
  abstract consumeRefresh(refreshHash: string, familyId: string, consumedAt: string): Promise<void>;
  abstract revokeFamily(familyId: string, revokedAt: string, reason: string): Promise<void>;
  abstract revokeUserFamilies(userId: string, revokedAt: string, reason: string): Promise<void>;
  abstract revokeUserFamiliesExcept(
    userId: string,
    exceptFamilyId: string,
    revokedAt: string,
    reason: string,
  ): Promise<void>;
  abstract listActiveByUser(userId: string): Promise<ActiveUserSessionRow[]>;
  abstract findByAccessHash(accessHash: string): Promise<SessionRecord | null>;
  findActiveAuthContext?(accessHash: string, orgId: string): Promise<ActiveAuthContext | null>;
  abstract findByRefreshHash(refreshHash: string): Promise<SessionRecord | null>;
  abstract findConsumedRefresh(refreshHash: string): Promise<ConsumedRefreshRecord | null>;
  abstract replaceAccessHash(sessionId: string, accessHash: string): Promise<void>;
}
