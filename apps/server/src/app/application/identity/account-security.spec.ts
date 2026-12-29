import { describe, expect, test } from 'bun:test';
import { TwoFactorInvalidException } from '../../domain/identity/identity.error.ts';
import { totpAtCounter } from '../../domain/identity/totp.ts';
import { isTwoFactorChallenge } from './login.use-case.ts';
import { SetScreenLockUseCase, VerifyScreenLockUseCase } from './screen-lock.use-cases.ts';
import { build } from './sessions.fixture.ts';
import {
  ConfirmTwoFactorUseCase,
  SetupTwoFactorUseCase,
  VerifyTwoFactorLoginUseCase,
} from './two-factor.use-cases.ts';

const NOW = '2026-10-14T12:00:00.000Z';
const LATER = '2026-10-14T12:00:30.000Z';

function principal(userId: string) {
  return {
    kind: 'user' as const,
    userId,
    capabilities: [],
    orgId: '',
    isHostAdmin: false,
  };
}

describe('two-factor login and screen lock', () => {
  test('confirmed authenticator codes gate the session and backup codes work once', async () => {
    const app = build();
    await app.users.insert({
      id: 'u-1',
      login: 'ann',
      name: 'Ann',
      passwordHash: 'pw$secret',
      createdAt: NOW,
    });
    const setup = new SetupTwoFactorUseCase(app.users, app.security, app.hasher, app.audit);
    const confirm = new ConfirmTwoFactorUseCase(app.security, app.audit);
    const verify = new VerifyTwoFactorLoginUseCase(app.security, app.loginUseCase, app.audit);
    const started = await setup.execute({
      principal: principal('u-1'),
      password: 'secret',
      now: NOW,
    });
    const code = totpAtCounter(started.secret, Math.floor(Date.parse(NOW) / 1000 / 30));
    const confirmed = await confirm.execute({
      principal: principal('u-1'),
      code,
      now: NOW,
    });
    expect(confirmed.backupCodes).toHaveLength(8);

    const challenge = await app.loginUseCase.execute({
      login: 'ann',
      password: 'secret',
      now: NOW,
    });
    expect(isTwoFactorChallenge(challenge)).toBe(true);
    if (!isTwoFactorChallenge(challenge)) {
      return;
    }
    expect(app.sessions.rows).toHaveLength(0);

    await expect(
      verify.execute({ challengeToken: challenge.challengeToken, code: '000000', now: LATER }),
    ).rejects.toBeInstanceOf(TwoFactorInvalidException);

    const backup = confirmed.backupCodes[0] ?? '';
    const tokens = await verify.execute({
      challengeToken: challenge.challengeToken,
      code: backup,
      now: LATER,
    });
    expect(isTwoFactorChallenge(tokens)).toBe(false);
    if (!isTwoFactorChallenge(tokens)) {
      expect(tokens.accessToken).toBeTruthy();
    }
    expect(app.sessions.rows).toHaveLength(1);

    const again = await app.loginUseCase.execute({ login: 'ann', password: 'secret', now: LATER });
    if (!isTwoFactorChallenge(again)) {
      throw new Error('expected a second challenge');
    }
    await expect(
      verify.execute({ challengeToken: again.challengeToken, code: backup, now: LATER }),
    ).rejects.toBeInstanceOf(TwoFactorInvalidException);
  });

  test('screen lock stores a pin and rejects the wrong code', async () => {
    const app = build();
    await app.users.insert({
      id: 'u-1',
      login: 'ann',
      name: 'Ann',
      passwordHash: 'pw$secret',
      createdAt: NOW,
    });
    const set = new SetScreenLockUseCase(app.users, app.security, app.hasher, app.audit);
    const verify = new VerifyScreenLockUseCase(app.security, app.hasher, app.attempts, app.audit);
    const saved = await set.execute({
      principal: principal('u-1'),
      password: 'secret',
      pin: '123456',
      timeoutSec: 300,
      now: NOW,
    });
    expect(saved.screenLockTimeoutSec).toBe(300);
    await expect(
      verify.execute({ principal: principal('u-1'), pin: '0000', now: NOW }),
    ).rejects.toThrow('Login or password is incorrect');
    await verify.execute({ principal: principal('u-1'), pin: '123456', now: NOW });
  });
});
