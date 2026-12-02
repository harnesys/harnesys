import { describe, expect, test } from 'bun:test';
import { isSecretEnvKey, scrubSecretEnv } from './process-secrets';

describe('platform secret env', () => {
  test('recognizes config and release secrets', () => {
    for (const key of [
      'HARNESYS_MASTER_KEY',
      'HARNESYS_GITHUB_APP_PRIVATE_KEY',
      'HARNESYS_GITHUB_APP_WEBHOOK_SECRET',
      'HARNESYS_GOOGLE_API_KEY',
      'HARNESYS_GOOGLE_CLIENT_SECRET',
      'DATABASE_URL',
      'NPM_TOKEN',
      'OWNER_PASSWORD',
      'POSTGRES_PASSWORD',
      'TAURI_SIGNING_PRIVATE_KEY',
      'TELEGRAM_API_HASH',
    ]) {
      expect(isSecretEnvKey(key)).toBe(true);
    }
    for (const key of [
      'HARNESYS_HOME',
      'HARNESYS_WEB_PORT',
      'SERVER_PORT',
      'TAURI_SIGNING_PUB_KEY',
    ]) {
      expect(isSecretEnvKey(key)).toBe(false);
    }
  });

  test('leaves no secret value behind and reports what it removed', () => {
    const env: NodeJS.ProcessEnv = {
      PATH: '/bin',
      HARNESYS_GOOGLE_API_KEY: 'secret-value',
      NPM_TOKEN: 'npm-secret',
      DATABASE_URL: 'postgres://harnesys:secret@postgres:5432/harnesys',
      POSTGRES_PASSWORD: 'postgres-secret',
    };
    expect(scrubSecretEnv(env)).toEqual([
      'HARNESYS_GOOGLE_API_KEY',
      'NPM_TOKEN',
      'DATABASE_URL',
      'POSTGRES_PASSWORD',
    ]);
    expect(env).toEqual({ PATH: '/bin' });
  });
});
