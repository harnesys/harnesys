import { Injectable } from '@harnesys/brix';
import {
  EMPTY_USER_SECURITY,
  type TwoFactorChallengeRecord,
  type UserSecurity,
  UserSecurityStore,
} from '../../domain/identity/user-security.port.ts';
import { IdentityPersistenceProvider } from '../persistence/persistence-provider.ts';
import {
  runIdentityTransaction,
  withIdentityExecutor,
  withIdentityReader,
} from '../persistence/transaction/identity-transaction.store.ts';

@Injectable()
export class UserSecurityStoreAdapter extends UserSecurityStore {
  constructor(private readonly identity: IdentityPersistenceProvider) {
    super();
  }

  async get(userId: string): Promise<UserSecurity> {
    return withIdentityReader(this.identity, async (executor) => {
      const row = await executor
        .selectFrom('users')
        .select([
          'totp_pending_secret',
          'totp_secret',
          'totp_enabled',
          'totp_backup_hashes',
          'totp_last_counter',
          'lock_pin_hash',
          'lock_timeout_sec',
        ])
        .where('id', '=', userId)
        .executeTakeFirst();
      if (!row) {
        return EMPTY_USER_SECURITY;
      }
      return {
        totpPendingSecret: row.totp_pending_secret,
        totpSecret: row.totp_secret,
        totpEnabled: row.totp_enabled !== 0,
        backupHashes: backupHashesOf(row.totp_backup_hashes),
        totpLastCounter: row.totp_last_counter,
        lockPinHash: row.lock_pin_hash,
        lockTimeoutSec: row.lock_timeout_sec,
      };
    });
  }

  async setPendingSecret(userId: string, secret: string, updatedAt: string): Promise<void> {
    await withIdentityExecutor(this.identity, async (executor) => {
      await executor
        .updateTable('users')
        .set({ totp_pending_secret: secret, updated_at: updatedAt })
        .where('id', '=', userId)
        .execute();
    });
  }

  async enableTotp(input: {
    userId: string;
    secret: string;
    backupHashes: string[];
    counter: number;
    updatedAt: string;
  }): Promise<void> {
    await withIdentityExecutor(this.identity, async (executor) => {
      await executor
        .updateTable('users')
        .set({
          totp_secret: input.secret,
          totp_pending_secret: null,
          totp_enabled: 1,
          totp_backup_hashes: JSON.stringify(input.backupHashes),
          totp_last_counter: input.counter,
          updated_at: input.updatedAt,
        })
        .where('id', '=', input.userId)
        .execute();
    });
  }

  async disableTotp(userId: string, updatedAt: string): Promise<void> {
    await withIdentityExecutor(this.identity, async (executor) => {
      await executor
        .updateTable('users')
        .set({
          totp_secret: null,
          totp_pending_secret: null,
          totp_enabled: 0,
          totp_backup_hashes: null,
          totp_last_counter: null,
          updated_at: updatedAt,
        })
        .where('id', '=', userId)
        .execute();
      await executor.deleteFrom('two_factor_challenges').where('user_id', '=', userId).execute();
    });
  }

  async commitTotpCounter(userId: string, counter: number, updatedAt: string): Promise<boolean> {
    return runIdentityTransaction(this.identity, async (trx) => {
      const row = await trx
        .selectFrom('users')
        .select('totp_last_counter')
        .where('id', '=', userId)
        .executeTakeFirst();
      if (!row) {
        return false;
      }
      if (row.totp_last_counter !== null && counter <= row.totp_last_counter) {
        return false;
      }
      await trx
        .updateTable('users')
        .set({ totp_last_counter: counter, updated_at: updatedAt })
        .where('id', '=', userId)
        .execute();
      return true;
    });
  }

  async consumeBackupHash(userId: string, hash: string, updatedAt: string): Promise<boolean> {
    return runIdentityTransaction(this.identity, async (trx) => {
      const row = await trx
        .selectFrom('users')
        .select('totp_backup_hashes')
        .where('id', '=', userId)
        .executeTakeFirst();
      if (!row) {
        return false;
      }
      const hashes = backupHashesOf(row.totp_backup_hashes);
      const next = hashes.filter((item) => item !== hash);
      if (next.length === hashes.length) {
        return false;
      }
      await trx
        .updateTable('users')
        .set({
          totp_backup_hashes: JSON.stringify(next),
          updated_at: updatedAt,
        })
        .where('id', '=', userId)
        .execute();
      return true;
    });
  }

  async setScreenLock(input: {
    userId: string;
    pinHash: string;
    timeoutSec: number;
    updatedAt: string;
  }): Promise<void> {
    await withIdentityExecutor(this.identity, async (executor) => {
      await executor
        .updateTable('users')
        .set({
          lock_pin_hash: input.pinHash,
          lock_timeout_sec: input.timeoutSec,
          updated_at: input.updatedAt,
        })
        .where('id', '=', input.userId)
        .execute();
    });
  }

  async clearScreenLock(userId: string, updatedAt: string): Promise<void> {
    await withIdentityExecutor(this.identity, async (executor) => {
      await executor
        .updateTable('users')
        .set({ lock_pin_hash: null, lock_timeout_sec: null, updated_at: updatedAt })
        .where('id', '=', userId)
        .execute();
    });
  }

  async replaceChallenge(record: TwoFactorChallengeRecord): Promise<void> {
    await withIdentityExecutor(this.identity, async (executor) => {
      await executor
        .deleteFrom('two_factor_challenges')
        .where('user_id', '=', record.userId)
        .execute();
      await executor
        .insertInto('two_factor_challenges')
        .values({
          token_hash: record.tokenHash,
          user_id: record.userId,
          expires_at: record.expiresAt,
          attempts: record.attempts,
          created_at: record.createdAt,
        })
        .execute();
    });
  }

  async findChallenge(tokenHash: string): Promise<TwoFactorChallengeRecord | null> {
    return withIdentityReader(this.identity, async (executor) => {
      const row = await executor
        .selectFrom('two_factor_challenges')
        .selectAll()
        .where('token_hash', '=', tokenHash)
        .executeTakeFirst();
      return row
        ? {
            tokenHash: row.token_hash,
            userId: row.user_id,
            expiresAt: row.expires_at,
            attempts: row.attempts,
            createdAt: row.created_at,
          }
        : null;
    });
  }

  async bumpChallenge(tokenHash: string): Promise<number | null> {
    return runIdentityTransaction(this.identity, async (trx) => {
      const row = await trx
        .selectFrom('two_factor_challenges')
        .select('attempts')
        .where('token_hash', '=', tokenHash)
        .executeTakeFirst();
      if (!row) {
        return null;
      }
      const attempts = row.attempts + 1;
      await trx
        .updateTable('two_factor_challenges')
        .set({ attempts })
        .where('token_hash', '=', tokenHash)
        .execute();
      return attempts;
    });
  }

  async deleteChallenge(tokenHash: string): Promise<void> {
    await withIdentityExecutor(this.identity, async (executor) => {
      await executor
        .deleteFrom('two_factor_challenges')
        .where('token_hash', '=', tokenHash)
        .execute();
    });
  }
}

function backupHashesOf(raw: string | null): string[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}
