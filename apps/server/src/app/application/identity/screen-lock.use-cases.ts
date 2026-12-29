import { ForbiddenException, Injectable, ValidationException } from '@harnesys/brix';
import {
  InvalidCredentialsException,
  ScreenLockNotConfiguredException,
} from '../../domain/identity/identity.error.ts';
import { IdentityAudit } from '../../domain/identity/identity-audit.port.ts';
import { PasswordHasher } from '../../domain/identity/password-hasher.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { LoginAttemptStore, UserRepository } from '../../domain/identity/user-repository.port.ts';
import { UserSecurityStore } from '../../domain/identity/user-security.port.ts';
import { identityAuditRow } from './identity-audit-row.ts';
import { accountLockException } from './login.use-case.ts';

export const SCREEN_LOCK_TIMEOUTS = [60, 300, 900, 1800, 3600] as const;
export type ScreenLockTimeoutSec = (typeof SCREEN_LOCK_TIMEOUTS)[number];

export function isScreenLockPin(pin: string): boolean {
  return /^\d{4,6}$/.test(pin);
}

export function isScreenLockTimeout(value: number): value is ScreenLockTimeoutSec {
  return (SCREEN_LOCK_TIMEOUTS as readonly number[]).includes(value);
}

function requireUser(principal: Principal): string {
  if (principal.kind !== 'user') {
    throw new ForbiddenException('A user session is required');
  }
  return principal.userId;
}

function lockAttemptKey(userId: string): string {
  return `lock:${userId}`;
}

@Injectable()
export class SetScreenLockUseCase {
  constructor(
    private readonly users: UserRepository,
    private readonly security: UserSecurityStore,
    private readonly hasher: PasswordHasher,
    private readonly audit: IdentityAudit,
  ) {}

  async execute(input: {
    principal: Principal;
    password: string;
    pin: string;
    timeoutSec: number;
    now?: string;
  }): Promise<{ screenLockTimeoutSec: number }> {
    const userId = requireUser(input.principal);
    const now = input.now ?? new Date().toISOString();
    if (!isScreenLockPin(input.pin) || !isScreenLockTimeout(input.timeoutSec)) {
      throw new ValidationException('Screen lock needs a 4–6 digit code and a supported timeout');
    }
    const user = await this.users.findById(userId);
    if (!user || !(await this.hasher.verify(input.password, user.passwordHash))) {
      throw new InvalidCredentialsException();
    }
    await this.security.setScreenLock({
      userId,
      pinHash: await this.hasher.hash(input.pin),
      timeoutSec: input.timeoutSec,
      updatedAt: now,
    });
    await this.audit.append(
      identityAuditRow(now, {
        actorKind: 'user',
        actorId: userId,
        action: 'screen_lock_set',
        result: 'ok',
        reason: null,
      }),
    );
    return { screenLockTimeoutSec: input.timeoutSec };
  }
}

@Injectable()
export class ClearScreenLockUseCase {
  constructor(
    private readonly users: UserRepository,
    private readonly security: UserSecurityStore,
    private readonly hasher: PasswordHasher,
    private readonly audit: IdentityAudit,
  ) {}

  async execute(input: {
    principal: Principal;
    password: string;
    now?: string;
  }): Promise<{ screenLockTimeoutSec: null }> {
    const userId = requireUser(input.principal);
    const now = input.now ?? new Date().toISOString();
    const user = await this.users.findById(userId);
    if (!user || !(await this.hasher.verify(input.password, user.passwordHash))) {
      throw new InvalidCredentialsException();
    }
    await this.security.clearScreenLock(userId, now);
    await this.audit.append(
      identityAuditRow(now, {
        actorKind: 'user',
        actorId: userId,
        action: 'screen_lock_cleared',
        result: 'ok',
        reason: null,
      }),
    );
    return { screenLockTimeoutSec: null };
  }
}

@Injectable()
export class VerifyScreenLockUseCase {
  constructor(
    private readonly security: UserSecurityStore,
    private readonly hasher: PasswordHasher,
    private readonly attempts: LoginAttemptStore,
    private readonly audit: IdentityAudit,
  ) {}

  async execute(input: { principal: Principal; pin: string; now?: string }): Promise<void> {
    const userId = requireUser(input.principal);
    const now = input.now ?? new Date().toISOString();
    const nowMs = Date.parse(now);
    const key = lockAttemptKey(userId);
    const locked = await accountLockException(this.attempts, key, nowMs);
    if (locked) {
      throw locked;
    }
    const security = await this.security.get(userId);
    if (!security.lockPinHash) {
      throw new ScreenLockNotConfiguredException();
    }
    const verified =
      isScreenLockPin(input.pin) && (await this.hasher.verify(input.pin, security.lockPinHash));
    if (!verified) {
      await this.attempts.record(key, now);
      const again = await accountLockException(this.attempts, key, nowMs);
      await this.audit.append(
        identityAuditRow(now, {
          actorKind: 'user',
          actorId: userId,
          action: 'screen_lock_failed',
          result: 'denied',
          reason: null,
        }),
      );
      if (again) {
        throw again;
      }
      throw new InvalidCredentialsException();
    }
    await this.attempts.clear(key);
    await this.audit.append(
      identityAuditRow(now, {
        actorKind: 'user',
        actorId: userId,
        action: 'screen_lock_unlocked',
        result: 'ok',
        reason: null,
      }),
    );
  }
}
