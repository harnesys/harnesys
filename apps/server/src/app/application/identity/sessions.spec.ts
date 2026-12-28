import { describe, expect, test } from 'bun:test';
import {
  AccountLockedException,
  InvalidCredentialsException,
  LoginRateLimitedException,
  SessionExpiredException,
  SessionReuseException,
} from '../../domain/identity/identity.error.ts';
import { hashToken } from './hash-token.ts';
import { build } from './sessions.fixture.ts';

const NOW = '2026-10-14T12:00:00.000Z';
const NOW_PLUS_SEC = '2026-10-14T12:00:01.000Z';
const NOW_PLUS_17_MIN = new Date(Date.parse(NOW) + 17 * 60 * 1000).toISOString();

describe('identity session use-cases', () => {
  test('refresh rotation detects reuse, revokes the family and logout revokes', async () => {
    const app = build();

    const owner = await app.owner.execute({
      login: 'owner',
      name: 'Owner',
      password: 'pw',
      now: NOW,
    });
    expect(owner.userId).toBeTruthy();
    expect((await app.users.findByLogin('owner'))?.name).toBe('Owner');
    await expect(
      app.owner.execute({ login: 'owner', name: 'Owner', password: 'pw', now: NOW }),
    ).rejects.toThrow();
    expect(app.audit.rows.some((row) => row.action === 'owner_init')).toBe(true);

    await app.users.insert({
      id: 'u-1',
      login: 'ann',
      name: 'Ann',
      passwordHash: 'pw$secret',
      createdAt: NOW,
    });

    const first = await app.login.execute({ login: 'ann', password: 'secret', now: NOW });
    expect(first.accessToken).toBeTruthy();
    expect(first.accessExpiresAt).toBe(new Date(Date.parse(NOW) + 10 * 60 * 1000).toISOString());
    expect(first.refreshExpiresAt).toBe(
      new Date(Date.parse(NOW) + 30 * 24 * 60 * 60 * 1000).toISOString(),
    );
    expect(app.sessions.rows[0]?.accessHash).toBe(await hashToken(first.accessToken));
    expect(app.sessions.rows[0]?.refreshHash).toBe(await hashToken(first.refreshToken));

    const second = await app.refresh.execute({
      refreshToken: first.refreshToken,
      now: NOW_PLUS_SEC,
    });
    expect(second.refreshToken).not.toBe(first.refreshToken);
    expect(second.refreshExpiresAt).toBe(
      new Date(Date.parse(NOW) + 30 * 24 * 60 * 60 * 1000).toISOString(),
    );
    expect(
      (await app.sessions.findConsumedRefresh(await hashToken(first.refreshToken)))?.familyId,
    ).toBe((await app.sessions.findByRefreshHash(await hashToken(second.refreshToken)))?.familyId);
    expect(await app.sessions.findByRefreshHash(await hashToken(first.refreshToken))).toBeNull();

    await expect(
      app.refresh.execute({ refreshToken: first.refreshToken, now: NOW_PLUS_SEC }),
    ).rejects.toThrow(SessionReuseException);
    const afterReuse = await app.sessions.findByRefreshHash(await hashToken(second.refreshToken));
    expect(afterReuse?.revokedReason).toBe('reuse');
    expect(afterReuse?.revokedAt).toBe(NOW_PLUS_SEC);
    await expect(
      app.refresh.execute({ refreshToken: second.refreshToken, now: NOW_PLUS_SEC }),
    ).rejects.toThrow(SessionExpiredException);
    expect(app.audit.rows.some((row) => row.action === 'reuse_revoked')).toBe(true);

    const third = await app.login.execute({ login: 'ann', password: 'secret', now: NOW_PLUS_SEC });
    await app.logout.execute({ refreshToken: third.refreshToken, now: NOW_PLUS_SEC });
    expect(
      (await app.sessions.findByRefreshHash(await hashToken(third.refreshToken)))?.revokedReason,
    ).toBe('logout');
    await expect(
      app.refresh.execute({ refreshToken: third.refreshToken, now: NOW_PLUS_SEC }),
    ).rejects.toThrow(SessionExpiredException);
    expect(app.audit.rows.some((row) => row.action === 'logout')).toBe(true);
    expect(app.audit.rows.some((row) => row.action === 'login')).toBe(true);
    expect(app.audit.rows.some((row) => row.action === 'refresh')).toBe(true);
  });

  test('login policy: generic failures lock the account for 15 minutes on 5 failures', async () => {
    const app = build();
    await app.users.insert({
      id: 'u-2',
      login: 'bob',
      name: 'Bob',
      passwordHash: 'pw$right',
      createdAt: NOW,
    });

    for (let index = 0; index < 5; index += 1) {
      await expect(
        app.login.execute({ login: 'bob', password: 'wrong', now: NOW }),
      ).rejects.toThrow(InvalidCredentialsException);
    }
    expect(app.attempts.countFor('bob')).toBe(5);

    let failure: unknown;
    try {
      await app.login.execute({ login: 'bob', password: 'right', now: NOW });
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(AccountLockedException);
    if (failure instanceof AccountLockedException) {
      expect(failure.retryAfterSec).toBe(900);
    }
    expect(app.attempts.countFor('bob')).toBe(5);
    expect(app.audit.rows.some((row) => row.action === 'locked')).toBe(true);

    const unlocked = await app.login.execute({
      login: 'bob',
      password: 'right',
      now: NOW_PLUS_17_MIN,
    });
    expect(unlocked.accessToken).toBeTruthy();
    expect(app.attempts.countFor('bob')).toBe(0);

    await expect(
      app.login.execute({ login: 'ghost', password: 'guess', now: NOW_PLUS_17_MIN }),
    ).rejects.toThrow(InvalidCredentialsException);
    expect(app.attempts.countFor('ghost')).toBe(1);
    expect(
      app.audit.rows.filter((row) => row.action === 'login_failed' && row.actorId === 'ghost')
        .length,
    ).toBe(1);
    expect(
      (await app.sessions.findByRefreshHash(await hashToken(unlocked.refreshToken)))?.userId,
    ).toBe('u-2');
  });

  test('successful login clears per-login attempts but preserves per-IP failure counter', async () => {
    const app = build();
    await app.users.insert({
      id: 'u-good',
      login: 'good',
      name: 'Good',
      passwordHash: 'pw$good-pass',
      createdAt: NOW,
    });

    const ip = '203.0.113.99';
    // 28 victim failures + 2 failed attempts on 'good' = 30 total IP failures.
    for (let index = 0; index < 28; index += 1) {
      await expect(
        app.login.execute({ login: `victim-${index}`, password: 'wrong', ip, now: NOW }),
      ).rejects.toThrow(InvalidCredentialsException);
      // Periodically succeed with a valid account from the same IP; this must not clear ipKey.
      if (index === 10 || index === 25) {
        await expect(
          app.login.execute({ login: 'good', password: 'wrong', ip, now: NOW }),
        ).rejects.toThrow(InvalidCredentialsException);
        expect(app.attempts.countFor('good')).toBe(1);
        const ok = await app.login.execute({ login: 'good', password: 'good-pass', ip, now: NOW });
        expect(ok.accessToken).toBeTruthy();
        expect(app.attempts.countFor('good')).toBe(0);
        expect(app.attempts.countFor(`ip:${ip}`)).toBeGreaterThan(index);
      }
    }
    expect(app.attempts.countFor(`ip:${ip}`)).toBe(30);

    await expect(
      app.login.execute({ login: 'good', password: 'good-pass', ip, now: NOW }),
    ).rejects.toThrow(LoginRateLimitedException);

    // After the lockout window decays naturally, login succeeds again.
    const afterWindow = await app.login.execute({
      login: 'good',
      password: 'good-pass',
      ip,
      now: NOW_PLUS_17_MIN,
    });
    expect(afterWindow.accessToken).toBeTruthy();
  });
});
