export interface IdentityLinkRecord {
  userId: string;
  provider: string;
  providerUserId: string;
  displayName: string | null;
  handle: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LinkIdentityInput {
  userId: string;
  provider: string;
  providerUserId: string;
  displayName?: string | null;
  handle?: string | null;
  at: string;
}

export interface IssueIdentityLinkCodeInput {
  userId: string;
  provider: string;
  codeHash: string;
  expiresAt: string;
  at: string;
}

export interface ConsumeIdentityLinkCodeInput {
  provider: string;
  codeHash: string;
  at: string;
}

export interface ConsumedIdentityLinkCode {
  userId: string;
}

export abstract class IdentityLinkRepository {
  abstract link(input: LinkIdentityInput): Promise<IdentityLinkRecord>;
  abstract findByIdentity(
    provider: string,
    providerUserId: string,
  ): Promise<IdentityLinkRecord | null>;
  abstract findForUser(userId: string, provider: string): Promise<IdentityLinkRecord | null>;
  abstract listByUser(userId: string): Promise<IdentityLinkRecord[]>;
  abstract unlink(userId: string, provider: string): Promise<void>;
  abstract issueCode(input: IssueIdentityLinkCodeInput): Promise<void>;
  abstract consumeCode(
    input: ConsumeIdentityLinkCodeInput,
  ): Promise<ConsumedIdentityLinkCode | null>;
}
