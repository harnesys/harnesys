import type { UpsertMembershipInput } from './user-repository.port.ts';

export interface MembershipRecord {
  userId: string;
  orgId: string;
  capabilities: string[];
  updatedAt: string;
}

export abstract class MembershipRepository {
  abstract upsert(membership: UpsertMembershipInput): Promise<void>;
  abstract upsertSync(membership: MembershipRecord): Promise<void>;
  abstract findByUserAndOrg(userId: string, orgId: string): Promise<MembershipRecord | null>;
  abstract listByUser(userId: string): Promise<MembershipRecord[]>;
  abstract listByOrg(orgId: string): Promise<MembershipRecord[]>;
  abstract remove(userId: string, orgId: string): Promise<void>;
}
