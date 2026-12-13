import type { GuardPolicy } from '@harnesys/contracts';

export interface ContentGuardSpend {
  calls: number;
  usd: number;
}

export abstract class ContentGuardPolicyStorePort {
  abstract policy(orgId: string): Promise<GuardPolicy>;
  abstract setPolicy(orgId: string, policy: GuardPolicy): Promise<void>;
  abstract spendToday(orgId: string): Promise<ContentGuardSpend>;
}
