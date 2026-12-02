import { describe, expect, test } from 'bun:test';
import type { AppConfig } from '../../../../config.schema.ts';
import { AppConfigSchema } from '../../../../config.schema.ts';
import { PostgresConfigurationException } from './postgres-configuration.error.ts';
import { PostgresPersistenceProvider } from './postgres-persistence-provider.ts';

function configWith(databaseUrl: string | undefined): AppConfig {
  return AppConfigSchema.parse({
    server: {},
    app: { name: 'Harnesys', version: 'test' },
    storage: { mode: '', databaseUrl },
  });
}

async function captureThrown(work: () => unknown): Promise<unknown> {
  try {
    await work();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe('PostgresPersistenceProvider configuration', () => {
  test('rejects openOrg with a typed error when DATABASE_URL is empty', async () => {
    const provider = new PostgresPersistenceProvider(configWith(''));

    const error = await captureThrown(() => provider.openOrg('org-a'));

    expect(error).toBeInstanceOf(PostgresConfigurationException);
    if (!(error instanceof PostgresConfigurationException)) {
      throw new Error('expected PostgresConfigurationException');
    }
    expect(error.errorCode).toBe('POSTGRES_CONFIGURATION_INVALID');
    await provider.onModuleDestroy();
  });

  test('rejects openOrg with a typed error when storage is absent', async () => {
    const config = AppConfigSchema.parse({
      server: {},
      app: { name: 'Harnesys', version: 'test' },
    });
    const provider = new PostgresPersistenceProvider(config);

    const error = await captureThrown(() => provider.openOrg('org-a'));

    expect(error).toBeInstanceOf(PostgresConfigurationException);
    await provider.onModuleDestroy();
  });

  test('onModuleDestroy is a no-op before the pool is opened', async () => {
    const provider = new PostgresPersistenceProvider(configWith('postgres://localhost/unused'));

    await provider.onModuleDestroy();
  });
});
