import {
  ConflictException,
  DomainException,
  EntityNotFoundException,
  HttpException,
} from '@harnesys/brix';

export class SessionRotationLostException extends DomainException {
  constructor() {
    super(
      'SESSION_ROTATION_LOST',
      'The refresh token was consumed or revoked by a concurrent request',
      undefined,
      409,
    );
  }
}

export class InvalidCredentialsException extends HttpException {
  constructor() {
    super(401, 'INVALID_CREDENTIALS', 'Login or password is incorrect');
  }
}

export class AccountLockedException extends HttpException {
  constructor(readonly retryAfterSec: number) {
    super(423, 'ACCOUNT_LOCKED', 'Too many failed logins; try again later', { retryAfterSec });
  }
}

export class LoginRateLimitedException extends HttpException {
  constructor(readonly retryAfterSec: number) {
    super(429, 'LOGIN_RATE_LIMITED', 'Too many login attempts from this source; try again later', {
      retryAfterSec,
    });
  }
}

export class SessionExpiredException extends HttpException {
  constructor() {
    super(401, 'SESSION_EXPIRED', 'Session is unknown, expired, or revoked');
  }
}

export class SessionReuseException extends HttpException {
  constructor() {
    super(401, 'SESSION_REUSE', 'Refresh token replay detected; the session family was revoked');
  }
}

export class UserInviteInvalidException extends HttpException {
  constructor() {
    super(410, 'INVITE_INVALID', 'Invite is unknown, expired, or already used');
  }
}

export class UserNotFoundException extends EntityNotFoundException {
  constructor(userId: string) {
    super(`User not found: ${userId}`, { userId });
  }
}

export class OwnerAlreadyInitializedException extends ConflictException {
  constructor() {
    super('Owner is already initialized; the users table is not empty');
  }
}

export class IdentityLinkConflictException extends ConflictException {
  constructor(provider: string) {
    super(`This ${provider} account is already linked to another user`);
  }
}

export class IdentityLinkCodeInvalidException extends HttpException {
  constructor() {
    super(410, 'LINK_CODE_INVALID', 'Link code is unknown, expired, or already used');
  }
}

export class TwoFactorInvalidException extends HttpException {
  constructor() {
    super(401, 'TWO_FACTOR_INVALID', 'Authenticator code is incorrect');
  }
}

export class TwoFactorChallengeExpiredException extends HttpException {
  constructor() {
    super(401, 'TWO_FACTOR_CHALLENGE_EXPIRED', 'The sign-in code expired; sign in again');
  }
}

export class TwoFactorAlreadyEnabledException extends HttpException {
  constructor() {
    super(409, 'TWO_FACTOR_ALREADY_ENABLED', 'Two-factor authentication is already enabled');
  }
}

export class TwoFactorNotEnabledException extends HttpException {
  constructor() {
    super(409, 'TWO_FACTOR_NOT_ENABLED', 'Two-factor authentication is not enabled');
  }
}

export class ScreenLockNotConfiguredException extends HttpException {
  constructor() {
    super(409, 'SCREEN_LOCK_NOT_CONFIGURED', 'Screen lock is not configured');
  }
}
