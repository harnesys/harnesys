import type { AccountRecord, AccountUpdatePatch } from '../records.ts';

export interface AccountIdentity {
  kind: string;
  externalAccountId: string;
  partition: string;
}

export abstract class AccountRepositoryPort {
  abstract list(orgId: string): Promise<AccountRecord[]>;
  abstract listByKind(orgId: string, kind: string): Promise<AccountRecord[]>;
  abstract listByApp(orgId: string, appId: string): Promise<AccountRecord[]>;
  abstract findById(orgId: string, accountId: string): Promise<AccountRecord | null>;
  abstract findByIdentity(orgId: string, identity: AccountIdentity): Promise<AccountRecord | null>;
  abstract insert(record: AccountRecord): Promise<void>;
  abstract update(
    orgId: string,
    accountId: string,
    patch: AccountUpdatePatch,
  ): Promise<AccountRecord>;
  abstract remove(orgId: string, accountId: string): Promise<void>;
}
