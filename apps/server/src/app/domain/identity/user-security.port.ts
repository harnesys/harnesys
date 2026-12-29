export interface UserSecurity {
  totpPendingSecret: string | null;
  totpSecret: string | null;
  totpEnabled: boolean;
  backupHashes: string[];
  totpLastCounter: number | null;
  lockPinHash: string | null;
  lockTimeoutSec: number | null;
}

export interface TwoFactorChallengeRecord {
  tokenHash: string;
  userId: string;
  expiresAt: string;
  attempts: number;
  createdAt: string;
}

export const EMPTY_USER_SECURITY: UserSecurity = {
  totpPendingSecret: null,
  totpSecret: null,
  totpEnabled: false,
  backupHashes: [],
  totpLastCounter: null,
  lockPinHash: null,
  lockTimeoutSec: null,
};

export abstract class UserSecurityStore {
  abstract get(userId: string): Promise<UserSecurity>;
  abstract setPendingSecret(userId: string, secret: string, updatedAt: string): Promise<void>;
  abstract enableTotp(input: {
    userId: string;
    secret: string;
    backupHashes: string[];
    counter: number;
    updatedAt: string;
  }): Promise<void>;
  abstract disableTotp(userId: string, updatedAt: string): Promise<void>;
  abstract commitTotpCounter(userId: string, counter: number, updatedAt: string): Promise<boolean>;
  abstract consumeBackupHash(userId: string, hash: string, updatedAt: string): Promise<boolean>;
  abstract setScreenLock(input: {
    userId: string;
    pinHash: string;
    timeoutSec: number;
    updatedAt: string;
  }): Promise<void>;
  abstract clearScreenLock(userId: string, updatedAt: string): Promise<void>;
  abstract replaceChallenge(record: TwoFactorChallengeRecord): Promise<void>;
  abstract findChallenge(tokenHash: string): Promise<TwoFactorChallengeRecord | null>;
  abstract bumpChallenge(tokenHash: string): Promise<number | null>;
  abstract deleteChallenge(tokenHash: string): Promise<void>;
}
