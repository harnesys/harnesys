export interface UserInviteRecord {
  id: string;
  orgId: string;
  code: string | null;
  codeHash: string;
  capabilities: string[];
  createdAt: string | null;
  expiresAt: string;
  usedAt: string | null;
  createdBy: string;
}

export interface InsertUserInviteInput {
  id: string;
  orgId: string;
  code: string;
  codeHash: string;
  capabilities: string[];
  createdAt: string;
  expiresAt: string;
  createdBy: string;
}

export abstract class UserInviteStore {
  abstract insert(invite: InsertUserInviteInput): Promise<void>;
  abstract findByCodeHash(codeHash: string): Promise<UserInviteRecord | null>;
  abstract listByOrg(orgId: string): Promise<UserInviteRecord[]>;
  abstract markUsed(id: string, usedAt: string): Promise<boolean>;
  abstract remove(orgId: string, inviteId: string): Promise<boolean>;
  abstract removePendingByOrg(orgId: string): Promise<number>;
}
