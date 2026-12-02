import { describe, expect, test } from 'bun:test';
import { AppConfigSchema } from '../../../config.schema.ts';
import { StorageSelection } from './storage-selection.ts';

const POSTGRES_URL = 'postgres://harnesys:secret@postgres:5432/harnesys';

function selectionWith(storage?: { mode: string; databaseUrl: string }): StorageSelection {
  const config = AppConfigSchema.parse({
    server: {},
    app: { name: 'Harnesys', version: 'test' },
    ...(storage === undefined ? {} : { storage }),
  });
  return new StorageSelection(config);
}

describe('StorageSelection', () => {
  test('selects sqlite when storage is absent', () => {
    const selection = selectionWith();

    expect(selection.mode).toBe('sqlite');
    expect(selection.select('sqlite', 'postgres')).toBe('sqlite');
  });

  test('selects postgres when DATABASE_URL is set', () => {
    const selection = selectionWith({ mode: '', databaseUrl: POSTGRES_URL });

    expect(selection.mode).toBe('postgres');
    expect(selection.select('sqlite', 'postgres')).toBe('postgres');
  });

  test('keeps sqlite when STORAGE=sqlite overrides DATABASE_URL', () => {
    const selection = selectionWith({ mode: 'sqlite', databaseUrl: POSTGRES_URL });

    expect(selection.mode).toBe('sqlite');
    expect(selection.select('sqlite', 'postgres')).toBe('sqlite');
  });
});
