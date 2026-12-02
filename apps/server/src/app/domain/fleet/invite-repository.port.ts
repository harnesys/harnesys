export interface InviteRecord {
  id: string;
  nodeName: string;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
}

export interface IssueInviteRecordInput {
  id: string;
  code: string;
  nodeName: string;
  expiresAt: string;
  createdAt: string;
}

export abstract class InviteRepository {
  abstract insert(orgId: string, invite: IssueInviteRecordInput): Promise<void>;
  abstract findByCode(orgId: string, code: string): Promise<InviteRecord | null>;
  abstract markUsed(orgId: string, inviteId: string, usedAt: string): Promise<boolean>;
  abstract listActive(orgId: string, nowIso: string): Promise<InviteRecord[]>;
  abstract revoke(orgId: string, inviteId: string, usedAt: string): Promise<boolean>;
}
