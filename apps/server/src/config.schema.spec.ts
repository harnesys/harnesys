import { describe, expect, test } from 'bun:test';
import { parseConfigYaml, readLoggingConfig } from '@harnesys/brix';
import { StorageConfigurationException } from './config/storage-config.ts';
import { AppConfigSchema, resolveAppCorsBinding } from './config.schema.ts';
import { EMBEDDED_APP_CONFIG_YML } from './const.ts';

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

describe('AppConfigSchema CORS wiring', () => {
  test('combines normalized PUBLIC_URL and HARNESYS_CORS_ORIGINS into server.cors', () => {
    const parsed = resolveAppCorsBinding({
      publicUrl: 'https://APP.Example.com/harnesys/',
      corsOrigins: ' https://admin.example.com:8443/path , *, https://app.example.com ',
      host: '0.0.0.0',
      environment: 'production',
      isDesktop: false,
    });

    expect(parsed).toEqual({
      allowedOrigins: ['https://app.example.com', 'https://admin.example.com:8443'],
      allowTauriOrigins: false,
      allowLocalDevOrigins: false,
      maxAge: 600,
    });
  });

  test('enables Tauri origins only on loopback host or desktop mode', () => {
    const loopback = resolveAppCorsBinding({
      publicUrl: '',
      corsOrigins: '',
      host: '127.0.0.1',
      environment: 'production',
      isDesktop: false,
    });
    expect(loopback.allowTauriOrigins).toBe(true);
    expect(loopback.allowLocalDevOrigins).toBe(false);

    const desktop = resolveAppCorsBinding({
      publicUrl: '',
      corsOrigins: '',
      host: '0.0.0.0',
      environment: 'production',
      isDesktop: true,
    });
    expect(desktop.allowTauriOrigins).toBe(true);
    expect(desktop.allowLocalDevOrigins).toBe(false);

    const nonLoopbackServer = resolveAppCorsBinding({
      publicUrl: '',
      corsOrigins: '',
      host: '0.0.0.0',
      environment: 'local',
      isDesktop: false,
    });
    expect(nonLoopbackServer.allowTauriOrigins).toBe(false);
    expect(nonLoopbackServer.allowLocalDevOrigins).toBe(true);
  });

  test('AppConfigSchema parses application.yml with HARNESYS_CORS_ORIGINS and is idempotent', () => {
    const raw = parseConfigYaml(EMBEDDED_APP_CONFIG_YML, {
      NODE_ENV: 'production',
      SERVER_HOST: '0.0.0.0',
      PUBLIC_URL: 'https://studio.example.com/app',
      HARNESYS_CORS_ORIGINS: 'https://console.example.com, https://ops.example.com:8443/',
    });
    const first = AppConfigSchema.parse(raw);
    const second = AppConfigSchema.parse(first);

    expect(first.harnesys.corsOrigins).toBe(
      'https://console.example.com, https://ops.example.com:8443/',
    );
    expect(first.server.cors?.allowedOrigins).toEqual([
      'https://studio.example.com',
      'https://console.example.com',
      'https://ops.example.com:8443',
    ]);
    expect(first.server.cors?.allowLocalDevOrigins).toBe(false);
    expect(second.server.cors).toEqual(first.server.cors);
  });
});

describe('AppConfigSchema trusted proxies wiring', () => {
  test('defaults harnesys.trustedProxies to empty string when harnesys section is absent', () => {
    const parsed = AppConfigSchema.parse(minimalConfig());
    expect(parsed.harnesys.trustedProxies).toBe('');
  });

  test('parses HARNESYS_TRUSTED_PROXIES from application.yml and is idempotent', () => {
    const raw = parseConfigYaml(EMBEDDED_APP_CONFIG_YML, {
      HARNESYS_TRUSTED_PROXIES: '10.0.0.0/8, 172.16.0.1, 2001:db8::/32',
    });
    const first = AppConfigSchema.parse(raw);
    const second = AppConfigSchema.parse(first);

    expect(first.harnesys.trustedProxies).toBe('10.0.0.0/8, 172.16.0.1, 2001:db8::/32');
    expect(second.harnesys.trustedProxies).toBe(first.harnesys.trustedProxies);
  });

  test('rejects invalid HARNESYS_TRUSTED_PROXIES entries at config parse', () => {
    for (const trustedProxies of ['not-an-ip', '10.0.0.0/33', '2001:db8::/129', '10.0.0.1/abc']) {
      expect(() =>
        AppConfigSchema.parse({
          ...minimalConfig(),
          harnesys: { trustedProxies },
        }),
      ).toThrow('Invalid HARNESYS_TRUSTED_PROXIES entry');
    }
  });
});

describe('application.yml logging configuration', () => {
  test('uses JSON lines (pretty=false) and omits file sink by default in production', () => {
    const raw = parseConfigYaml(EMBEDDED_APP_CONFIG_YML, { NODE_ENV: 'production' });
    const logging = readLoggingConfig(raw, 'production');

    expect(logging).toEqual({
      level: 'info',
      pretty: false,
      file: undefined,
    });
  });

  test('uses pretty logging by default in local environment', () => {
    const raw = parseConfigYaml(EMBEDDED_APP_CONFIG_YML, { NODE_ENV: 'local' });
    const logging = readLoggingConfig(raw, 'local');

    expect(logging).toEqual({
      level: 'info',
      pretty: true,
      file: undefined,
    });
  });

  test('respects LOG_LEVEL, LOG_PRETTY and LOG_FILE_PATH overrides', () => {
    const raw = parseConfigYaml(EMBEDDED_APP_CONFIG_YML, {
      NODE_ENV: 'production',
      LOG_LEVEL: 'debug',
      LOG_PRETTY: 'true',
      LOG_FILE_PATH: '/data/logs/app.log',
    });
    const logging = readLoggingConfig(raw, 'production');

    expect(logging).toEqual({
      level: 'debug',
      pretty: true,
      file: {
        path: '/data/logs/app.log',
        maxSizeBytes: 10_485_760,
        maxFiles: 5,
      },
    });
  });
});
