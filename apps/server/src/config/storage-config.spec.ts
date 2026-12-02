import { describe, expect, test } from 'bun:test';
import { resolveStorageConfig, StorageConfigurationException } from './storage-config.ts';

const POSTGRES_URL = 'postgres://harnesys:secret@postgres:5432/harnesys';

describe('resolveStorageConfig', () => {
  test('STORAGE=sqlite wins over DATABASE_URL', () => {
    expect(resolveStorageConfig({ mode: 'sqlite', databaseUrl: POSTGRES_URL })).toEqual({
      mode: 'sqlite',
      databaseUrl: '',
    });
    expect(resolveStorageConfig({ mode: 'sqlite', databaseUrl: '' })).toEqual({
      mode: 'sqlite',
      databaseUrl: '',
    });
  });

  test('DATABASE_URL selects postgres when STORAGE is empty', () => {
    expect(resolveStorageConfig({ mode: '', databaseUrl: POSTGRES_URL })).toEqual({
      mode: 'postgres',
      databaseUrl: POSTGRES_URL,
    });
  });

  test('STORAGE=postgres with DATABASE_URL selects postgres', () => {
    expect(resolveStorageConfig({ mode: 'postgres', databaseUrl: POSTGRES_URL })).toEqual({
      mode: 'postgres',
      databaseUrl: POSTGRES_URL,
    });
  });

  test('STORAGE=postgres without DATABASE_URL is a configuration error', () => {
    expect(() => resolveStorageConfig({ mode: 'postgres', databaseUrl: '' })).toThrow(
      StorageConfigurationException,
    );
    expect(() => resolveStorageConfig({ mode: 'postgres', databaseUrl: '  ' })).toThrow(
      'DATABASE_URL',
    );
  });

  test('both empty selects sqlite', () => {
    expect(resolveStorageConfig({ mode: '', databaseUrl: '' })).toEqual({
      mode: 'sqlite',
      databaseUrl: '',
    });
  });

  test('unknown STORAGE value is rejected instead of falling back', () => {
    expect(() => resolveStorageConfig({ mode: 'mysql', databaseUrl: POSTGRES_URL })).toThrow(
      'Unknown STORAGE value',
    );
  });

  test('mode is case-insensitive and both values are trimmed', () => {
    expect(resolveStorageConfig({ mode: ' SQLite ', databaseUrl: POSTGRES_URL })).toEqual({
      mode: 'sqlite',
      databaseUrl: '',
    });
    expect(
      resolveStorageConfig({
        mode: ' POSTGRES ',
        databaseUrl: ` ${POSTGRES_URL} `,
      }),
    ).toEqual({ mode: 'postgres', databaseUrl: POSTGRES_URL });
    expect(resolveStorageConfig({ mode: '  ', databaseUrl: POSTGRES_URL })).toEqual({
      mode: 'postgres',
      databaseUrl: POSTGRES_URL,
    });
  });

  test('error messages omit the database URL', () => {
    let message = '';
    try {
      resolveStorageConfig({ mode: 'mysql', databaseUrl: POSTGRES_URL });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('Unknown STORAGE value');
    expect(message).not.toContain(POSTGRES_URL);
    expect(message).not.toContain('secret');
  });
});
