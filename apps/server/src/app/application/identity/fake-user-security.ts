import {
  EMPTY_USER_SECURITY,
  type TwoFactorChallengeRecord,
  type UserSecurity,
  UserSecurityStore,
} from '../../domain/identity/user-security.port.ts';

export class FakeSecurity extends UserSecurityStore {
  readonly byUser = new Map<string, UserSecurity>();
  readonly challenges: TwoFactorChallengeRecord[] = [];

  private row(userId: string): UserSecurity {
    const existing = this.byUser.get(userId);
    if (existing) {
      return existing;
    }
    const created = { ...EMPTY_USER_SECURITY, backupHashes: [] };
    this.byUser.set(userId, created);
    return created;
  }

  async get(userId: string): Promise<UserSecurity> {
    return this.row(userId);
  }

  async setPendingSecret(userId: string, secret: string): Promise<void> {
    this.row(userId).totpPendingSecret = secret;
  }

  async enableTotp(input: {
    userId: string;
    secret: string;
    backupHashes: string[];
    counter: number;
  }): Promise<void> {
    const row = this.row(input.userId);
    row.totpSecret = input.secret;
    row.totpPendingSecret = null;
    row.totpEnabled = true;
    row.backupHashes = [...input.backupHashes];
    row.totpLastCounter = input.counter;
  }

  async disableTotp(userId: string): Promise<void> {
    const row = this.row(userId);
    row.totpSecret = null;
    row.totpPendingSecret = null;
    row.totpEnabled = false;
    row.backupHashes = [];
    row.totpLastCounter = null;
    this.challenges.splice(
      0,
      this.challenges.length,
      ...this.challenges.filter((item) => item.userId !== userId),
    );
  }

  async commitTotpCounter(userId: string, counter: number): Promise<boolean> {
    const row = this.row(userId);
    if (row.totpLastCounter !== null && counter <= row.totpLastCounter) {
      return false;
    }
    row.totpLastCounter = counter;
    return true;
  }

  async consumeBackupHash(userId: string, hash: string): Promise<boolean> {
    const row = this.row(userId);
    const next = row.backupHashes.filter((item) => item !== hash);
    if (next.length === row.backupHashes.length) {
      return false;
    }
    row.backupHashes = next;
    return true;
  }

  async setScreenLock(input: {
    userId: string;
    pinHash: string;
    timeoutSec: number;
  }): Promise<void> {
    const row = this.row(input.userId);
    row.lockPinHash = input.pinHash;
    row.lockTimeoutSec = input.timeoutSec;
  }

  async clearScreenLock(userId: string): Promise<void> {
    const row = this.row(userId);
    row.lockPinHash = null;
    row.lockTimeoutSec = null;
  }

  async replaceChallenge(record: TwoFactorChallengeRecord): Promise<void> {
    this.challenges.splice(
      0,
      this.challenges.length,
      ...this.challenges.filter((item) => item.userId !== record.userId),
      record,
    );
  }

  async findChallenge(tokenHash: string): Promise<TwoFactorChallengeRecord | null> {
    return this.challenges.find((item) => item.tokenHash === tokenHash) ?? null;
  }

  async bumpChallenge(tokenHash: string): Promise<number | null> {
    const row = this.challenges.find((item) => item.tokenHash === tokenHash);
    if (!row) {
      return null;
    }
    row.attempts += 1;
    return row.attempts;
  }

  async deleteChallenge(tokenHash: string): Promise<void> {
    this.challenges.splice(
      0,
      this.challenges.length,
      ...this.challenges.filter((item) => item.tokenHash !== tokenHash),
    );
  }
}
