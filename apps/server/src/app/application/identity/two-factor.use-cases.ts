import { randomInt } from 'node:crypto';
import { ForbiddenException, Injectable, ValidationException } from '@harnesys/brix';
import {
  InvalidCredentialsException,
  TwoFactorAlreadyEnabledException,
  TwoFactorChallengeExpiredException,
  TwoFactorInvalidException,
  TwoFactorNotEnabledException,
} from '../../domain/identity/identity.error.ts';
import { IdentityAudit } from '../../domain/identity/identity-audit.port.ts';
import { PasswordHasher } from '../../domain/identity/password-hasher.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { generateTotpSecret, matchingTotpCounter, otpauthUrl } from '../../domain/identity/totp.ts';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import { UserSecurityStore } from '../../domain/identity/user-security.port.ts';
import { hashToken } from './hash-token.ts';
import { identityAuditRow } from './identity-audit-row.ts';
import { type LoginOutcome, LoginUseCase } from './login.use-case.ts';

export const TWO_FACTOR_MAX_ATTEMPTS = 5;
export const BACKUP_CODE_COUNT = 8;

export interface TwoFactorSetupResult {
  secret: string;
  otpauthUrl: string;
}

export interface TwoFactorConfirmResult {
  backupCodes: string[];
}

function requireUser(principal: Principal): string {
  if (principal.kind !== 'user') {
    throw new ForbiddenException('A user session is required');
  }
  return principal.userId;
}

async function requirePassword(
  users: UserRepository,
  hasher: PasswordHasher,
  userId: string,
  password: string,
): Promise<void> {
  const user = await users.findById(userId);
  if (!user || !(await hasher.verify(password, user.passwordHash))) {
    throw new InvalidCredentialsException();
  }
}

function backupCode(): string {
  return randomInt(0, 100_000_000).toString().padStart(8, '0');
}

@Injectable()
export class SetupTwoFactorUseCase {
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
  }): Promise<TwoFactorSetupResult> {
    const userId = requireUser(input.principal);
    const now = input.now ?? new Date().toISOString();
    await requirePassword(this.users, this.hasher, userId, input.password);
    const security = await this.security.get(userId);
    if (security.totpEnabled) {
      throw new TwoFactorAlreadyEnabledException();
    }
    const user = await this.users.findById(userId);
    if (!user) {
      throw new InvalidCredentialsException();
    }
    const secret = generateTotpSecret();
    await this.security.setPendingSecret(userId, secret, now);
    await this.audit.append(
      identityAuditRow(now, {
        actorKind: 'user',
        actorId: userId,
        action: 'two_factor_setup',
        result: 'ok',
        reason: null,
      }),
    );
    return { secret, otpauthUrl: otpauthUrl(secret, user.login) };
  }
}

@Injectable()
export class ConfirmTwoFactorUseCase {
  constructor(
    private readonly security: UserSecurityStore,
    private readonly audit: IdentityAudit,
  ) {}

  async execute(input: {
    principal: Principal;
    code: string;
    now?: string;
  }): Promise<TwoFactorConfirmResult> {
    const userId = requireUser(input.principal);
    const now = input.now ?? new Date().toISOString();
    const security = await this.security.get(userId);
    if (security.totpEnabled) {
      throw new TwoFactorAlreadyEnabledException();
    }
    if (!security.totpPendingSecret) {
      throw new ValidationException('Start two-factor setup before confirming a code');
    }
    const counter = matchingTotpCounter(security.totpPendingSecret, input.code, Date.parse(now));
    if (counter === null) {
      throw new TwoFactorInvalidException();
    }
    const backupCodes = Array.from({ length: BACKUP_CODE_COUNT }, () => backupCode());
    await this.security.enableTotp({
      userId,
      secret: security.totpPendingSecret,
      backupHashes: backupCodes.map((code) => hashToken(code)),
      counter,
      updatedAt: now,
    });
    await this.audit.append(
      identityAuditRow(now, {
        actorKind: 'user',
        actorId: userId,
        action: 'two_factor_enabled',
        result: 'ok',
        reason: null,
      }),
    );
    return { backupCodes };
  }
}

@Injectable()
export class DisableTwoFactorUseCase {
  constructor(
    private readonly users: UserRepository,
    private readonly security: UserSecurityStore,
    private readonly hasher: PasswordHasher,
    private readonly audit: IdentityAudit,
  ) {}

  async execute(input: {
    principal: Principal;
    password: string;
    code: string;
    now?: string;
  }): Promise<void> {
    const userId = requireUser(input.principal);
    const now = input.now ?? new Date().toISOString();
    await requirePassword(this.users, this.hasher, userId, input.password);
    const security = await this.security.get(userId);
    if (!security.totpEnabled || !security.totpSecret) {
      throw new TwoFactorNotEnabledException();
    }
    const accepted = await acceptSecondFactor({
      security: this.security,
      userId,
      secret: security.totpSecret,
      lastCounter: security.totpLastCounter,
      code: input.code,
      now,
    });
    if (!accepted) {
      throw new TwoFactorInvalidException();
    }
    await this.security.disableTotp(userId, now);
    await this.audit.append(
      identityAuditRow(now, {
        actorKind: 'user',
        actorId: userId,
        action: 'two_factor_disabled',
        result: 'ok',
        reason: null,
      }),
    );
  }
}

@Injectable()
export class VerifyTwoFactorLoginUseCase {
  constructor(
    private readonly security: UserSecurityStore,
    private readonly login: LoginUseCase,
    private readonly audit: IdentityAudit,
  ) {}

  async execute(input: {
    challengeToken: string;
    code: string;
    now?: string;
  }): Promise<LoginOutcome> {
    const now = input.now ?? new Date().toISOString();
    const nowMs = Date.parse(now);
    const tokenHash = hashToken(input.challengeToken);
    const challenge = await this.security.findChallenge(tokenHash);
    if (!challenge || Date.parse(challenge.expiresAt) <= nowMs) {
      if (challenge) {
        await this.security.deleteChallenge(tokenHash);
      }
      throw new TwoFactorChallengeExpiredException();
    }
    const security = await this.security.get(challenge.userId);
    if (!security.totpEnabled || !security.totpSecret) {
      await this.security.deleteChallenge(tokenHash);
      throw new TwoFactorChallengeExpiredException();
    }
    const accepted = await acceptSecondFactor({
      security: this.security,
      userId: challenge.userId,
      secret: security.totpSecret,
      lastCounter: security.totpLastCounter,
      code: input.code,
      now,
    });
    if (!accepted) {
      const attempts = (await this.security.bumpChallenge(tokenHash)) ?? TWO_FACTOR_MAX_ATTEMPTS;
      await this.audit.append(
        identityAuditRow(now, {
          actorKind: 'anonymous',
          actorId: challenge.userId,
          action: 'two_factor_failed',
          result: 'denied',
          reason: null,
        }),
      );
      if (attempts >= TWO_FACTOR_MAX_ATTEMPTS) {
        await this.security.deleteChallenge(tokenHash);
        throw new TwoFactorChallengeExpiredException();
      }
      throw new TwoFactorInvalidException();
    }
    await this.security.deleteChallenge(tokenHash);
    return await this.login.issueSession(challenge.userId, now, nowMs);
  }
}

export async function acceptSecondFactor(input: {
  security: UserSecurityStore;
  userId: string;
  secret: string;
  lastCounter: number | null;
  code: string;
  now: string;
}): Promise<boolean> {
  const normalized = input.code.replace(/[\s-]/g, '');
  if (/^\d{6}$/.test(normalized)) {
    const counter = matchingTotpCounter(input.secret, normalized, Date.parse(input.now));
    if (counter === null) {
      return false;
    }
    if (input.lastCounter !== null && counter <= input.lastCounter) {
      return false;
    }
    return await input.security.commitTotpCounter(input.userId, counter, input.now);
  }
  if (/^\d{8}$/.test(normalized)) {
    return await input.security.consumeBackupHash(input.userId, hashToken(normalized), input.now);
  }
  return false;
}
