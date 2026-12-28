import { describe, expect, test } from 'bun:test';
import { StorageConfigurationException } from './config/storage-config.ts';
import { AppConfigSchema } from './config.schema.ts';

const POSTGRES_URL = 'postgres://harnesys:secret@postgres:5432/harnesys';

function minimalConfig(): Record<string, unknown> {
  return {
    server: { host: '127.0.0.1', port: 47474, api: { prefix: 'api' } },
    app: { name: 'Harnesys', version: '0.1.0' },
  };
}

describe('AppConfigSchema storage', () => {
  test('defaults to sqlite when storage is absent', () => {
    const parsed = AppConfigSchema.parse(minimalConfig());
    expect(parsed.storage).toEqual({ mode: 'sqlite', databaseUrl: '' });
  });

  test('parses empty storage values as sqlite', () => {
    const parsed = AppConfigSchema.parse({
      ...minimalConfig(),
      storage: { mode: '', databaseUrl: '' },
    });
    expect(parsed.storage).toEqual({ mode: 'sqlite', databaseUrl: '' });
  });

  test('parses DATABASE_URL into postgres', () => {
    const parsed = AppConfigSchema.parse({
      ...minimalConfig(),
      storage: { mode: '', databaseUrl: POSTGRES_URL },
    });
    expect(parsed.storage).toEqual({
      mode: 'postgres',
      databaseUrl: POSTGRES_URL,
    });
  });

  test('parses STORAGE=sqlite with DATABASE_URL as sqlite', () => {
    const parsed = AppConfigSchema.parse({
      ...minimalConfig(),
      storage: { mode: 'sqlite', databaseUrl: POSTGRES_URL },
    });
    expect(parsed.storage).toEqual({ mode: 'sqlite', databaseUrl: '' });
  });

  test('rejects STORAGE=postgres without DATABASE_URL at config parse', () => {
    expect(() =>
      AppConfigSchema.parse({
        ...minimalConfig(),
        storage: { mode: 'postgres', databaseUrl: '' },
      }),
    ).toThrow(StorageConfigurationException);
    expect(() =>
      AppConfigSchema.parse({
        ...minimalConfig(),
        storage: { mode: 'postgres', databaseUrl: '' },
      }),
    ).toThrow('DATABASE_URL');
  });

  test('rejects an unknown STORAGE value at config parse', () => {
    expect(() =>
      AppConfigSchema.parse({
        ...minimalConfig(),
        storage: { mode: 'mysql', databaseUrl: POSTGRES_URL },
      }),
    ).toThrow('Unknown STORAGE value');
  });

  test('accepts empty or 32-byte base64 harnesys.masterKey', () => {
    const validKey = Buffer.alloc(32, 7).toString('base64');
    expect(AppConfigSchema.parse(minimalConfig()).harnesys.masterKey).toBe('');
    expect(
      AppConfigSchema.parse({
        ...minimalConfig(),
        harnesys: { masterKey: validKey },
      }).harnesys.masterKey,
    ).toBe(validKey);
  });

  test('rejects invalid or wrong-length harnesys.masterKey', () => {
    for (const masterKey of ['not-base64!', Buffer.alloc(31).toString('base64'), 'AA==']) {
      expect(() =>
        AppConfigSchema.parse({
          ...minimalConfig(),
          harnesys: { masterKey },
        }),
      ).toThrow('Invalid master key length');
    }
  });

  test('keeps harnesys.push optional with empty string defaults', () => {
    const absent = AppConfigSchema.parse(minimalConfig());
    expect(absent.harnesys.push).toBeUndefined();
    const empty = AppConfigSchema.parse({
      ...minimalConfig(),
      harnesys: { push: { subject: null, publicKey: null, privateKey: null } },
    });
    expect(empty.harnesys.push).toEqual({ subject: '', publicKey: '', privateKey: '' });
    const configured = AppConfigSchema.parse({
      ...minimalConfig(),
      harnesys: {
        push: {
          subject: 'mailto:ops@example.com',
          publicKey: 'pub',
          privateKey: 'priv',
        },
      },
    });
    expect(configured.harnesys.push).toEqual({
      subject: 'mailto:ops@example.com',
      publicKey: 'pub',
      privateKey: 'priv',
    });
  });
});
