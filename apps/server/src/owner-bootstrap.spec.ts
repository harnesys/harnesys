import { describe, expect, test } from 'bun:test';
import { OwnerAlreadyInitializedException } from './app/domain/identity/identity.error.ts';
import { runOwnerBootstrap } from './owner-bootstrap.ts';

function createLoggerSpy() {
  const entries: Array<{ level: 'info' | 'warn' | 'error'; message: string }> = [];
  return {
    entries,
    logger: {
      info(_fields: Record<string, unknown>, message: string): void {
        entries.push({ level: 'info', message });
      },
      warn(_fields: Record<string, unknown>, message: string): void {
        entries.push({ level: 'warn', message });
      },
      error(_fields: Record<string, unknown>, message: string): void {
        entries.push({ level: 'error', message });
      },
    },
  };
}

describe('owner bootstrap', () => {
  test('fails fast when HARNESYS_WEB_ENABLED=false, users count is 0, and OWNER_PASSWORD is missing', async () => {
    const { logger, entries } = createLoggerSpy();
    let initCalled = false;

    const ok = await runOwnerBootstrap({
      webEnabled: false,
      ownerPassword: undefined,
      ownerLogin: 'owner',
      ownerName: 'Owner',
      initOwner: {
        execute: async () => {
          initCalled = true;
          return { userId: 'u-1' };
        },
      },
      users: { count: async () => 0 },
      logger,
    });

    expect(ok).toBe(false);
    expect(initCalled).toBe(false);
    expect(entries.some((entry) => entry.level === 'error')).toBe(true);
  });

  test('fails fast when HARNESYS_WEB_ENABLED=false, users count is 0, and OWNER_PASSWORD is empty', async () => {
    const { logger, entries } = createLoggerSpy();

    const ok = await runOwnerBootstrap({
      webEnabled: false,
      ownerPassword: '',
      ownerLogin: 'owner',
      ownerName: 'Owner',
      initOwner: { execute: async () => ({ userId: 'u-1' }) },
      users: { count: async () => 0 },
      logger,
    });

    expect(ok).toBe(false);
    expect(entries.some((entry) => entry.level === 'error')).toBe(true);
  });

  test('succeeds on restart of an already-initialized API-only node without OWNER_PASSWORD', async () => {
    const { logger, entries } = createLoggerSpy();
    let initCalled = false;

    const ok = await runOwnerBootstrap({
      webEnabled: false,
      ownerPassword: undefined,
      ownerLogin: 'owner',
      ownerName: 'Owner',
      initOwner: {
        execute: async () => {
          initCalled = true;
          return { userId: 'u-1' };
        },
      },
      users: { count: async () => 1 },
      logger,
    });

    expect(ok).toBe(true);
    expect(initCalled).toBe(false);
    expect(entries).toEqual([]);
  });

  test('creates the initial owner when OWNER_PASSWORD is provided in API-only mode', async () => {
    const { logger, entries } = createLoggerSpy();
    const received: Array<{ login: string; name: string; password: string }> = [];

    const ok = await runOwnerBootstrap({
      webEnabled: false,
      ownerPassword: 'initial-password',
      ownerLogin: 'admin',
      ownerName: 'Admin User',
      initOwner: {
        execute: async (input) => {
          received.push({ login: input.login, name: input.name, password: input.password });
          return { userId: 'user-1' };
        },
      },
      users: { count: async () => 0 },
      logger,
    });

    expect(ok).toBe(true);
    expect(received).toEqual([
      { login: 'admin', name: 'Admin User', password: 'initial-password' },
    ]);
    expect(entries).toEqual([{ level: 'info', message: 'owner created from env' }]);
  });

  test('ignores OWNER_PASSWORD gracefully when users already exist', async () => {
    const { logger, entries } = createLoggerSpy();

    const ok = await runOwnerBootstrap({
      webEnabled: false,
      ownerPassword: 'initial-password',
      ownerLogin: 'owner',
      ownerName: 'Owner',
      initOwner: {
        execute: async () => {
          throw new OwnerAlreadyInitializedException();
        },
      },
      users: { count: async () => 2 },
      logger,
    });

    expect(ok).toBe(true);
    expect(entries).toEqual([
      { level: 'info', message: 'users already exist, OWNER_PASSWORD ignored' },
    ]);
  });

  test('allows first boot without OWNER_PASSWORD when web UI is enabled', async () => {
    const { logger, entries } = createLoggerSpy();
    let countCalled = false;

    const ok = await runOwnerBootstrap({
      webEnabled: true,
      ownerPassword: undefined,
      ownerLogin: 'owner',
      ownerName: 'Owner',
      initOwner: { execute: async () => ({ userId: 'u-1' }) },
      users: {
        count: async () => {
          countCalled = true;
          return 0;
        },
      },
      logger,
    });

    expect(ok).toBe(true);
    expect(countCalled).toBe(false);
    expect(entries).toEqual([]);
  });

  test('fails fast when initOwner throws an unexpected error', async () => {
    const { logger, entries } = createLoggerSpy();

    const ok = await runOwnerBootstrap({
      webEnabled: true,
      ownerPassword: 'strong-initial-password',
      ownerLogin: 'owner',
      ownerName: 'Owner',
      isProduction: true,
      initOwner: {
        execute: async () => {
          throw new Error('database unavailable');
        },
      },
      users: { count: async () => 0 },
      logger,
    });

    expect(ok).toBe(false);
    expect(entries.some((entry) => entry.level === 'error')).toBe(true);
  });

  test('rejects short and placeholder OWNER_PASSWORD values in production', async () => {
    for (const weak of ['short', 'change-me', 'Change-Me', 'password1234', 'admin12345678']) {
      const { logger, entries } = createLoggerSpy();
      let initCalled = false;

      const ok = await runOwnerBootstrap({
        webEnabled: true,
        ownerPassword: weak,
        ownerLogin: 'owner',
        ownerName: 'Owner',
        isProduction: true,
        initOwner: {
          execute: async () => {
            initCalled = true;
            return { userId: 'u-1' };
          },
        },
        users: { count: async () => 0 },
        logger,
      });

      expect(ok).toBe(false);
      expect(initCalled).toBe(false);
      expect(entries.some((entry) => entry.level === 'error')).toBe(true);
    }
  });

  test('accepts strong >= 12 character OWNER_PASSWORD in production', async () => {
    const { logger, entries } = createLoggerSpy();
    const ok = await runOwnerBootstrap({
      webEnabled: true,
      ownerPassword: 'my-strong-unique-pass-2026',
      ownerLogin: 'owner',
      ownerName: 'Owner',
      isProduction: true,
      initOwner: { execute: async () => ({ userId: 'u-prod' }) },
      users: { count: async () => 0 },
      logger,
    });

    expect(ok).toBe(true);
    expect(entries).toEqual([{ level: 'info', message: 'owner created from env' }]);
  });

  test('ignores weak OWNER_PASSWORD in production when users already exist on restart', async () => {
    const { logger, entries } = createLoggerSpy();
    let initCalled = false;
    const ok = await runOwnerBootstrap({
      webEnabled: true,
      ownerPassword: 'change-me',
      ownerLogin: 'owner',
      ownerName: 'Owner',
      isProduction: true,
      initOwner: {
        execute: async () => {
          initCalled = true;
          return { userId: 'u-1' };
        },
      },
      users: { count: async () => 1 },
      logger,
    });

    expect(ok).toBe(true);
    expect(initCalled).toBe(false);
    expect(entries).toEqual([
      { level: 'info', message: 'users already exist, OWNER_PASSWORD ignored' },
    ]);
  });
});
