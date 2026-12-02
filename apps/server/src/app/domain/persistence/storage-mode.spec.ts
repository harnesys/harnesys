import { afterEach, describe, expect, test } from 'bun:test';
import {
  StorageModeReboundException,
  UnsupportedOnThisDeploymentException,
} from './storage-mode.error.ts';
import {
  assertSqliteStorage,
  bindStorageMode,
  currentStorageMode,
  DEFAULT_STORAGE_MODE,
  unbindStorageMode,
} from './storage-mode.ts';

describe('storage mode binding', () => {
  afterEach(unbindStorageMode);

  test('defaults to sqlite so the SQLite deployment keeps working unbound', () => {
    expect(DEFAULT_STORAGE_MODE).toBe('sqlite');
    expect(currentStorageMode()).toBe('sqlite');
    expect(() => assertSqliteStorage('The org.db file', 'org-1')).not.toThrow();
  });

  test('postgres mode rejects SQLite file access with a 503 contract', () => {
    bindStorageMode('postgres');

    expect(currentStorageMode()).toBe('postgres');
    const error = capture(() => assertSqliteStorage('The org.db file', 'org-1'));

    expect(error).toBeInstanceOf(UnsupportedOnThisDeploymentException);
    if (!(error instanceof UnsupportedOnThisDeploymentException)) {
      throw new Error('expected UnsupportedOnThisDeploymentException');
    }
    expect(error.errorCode).toBe('UNSUPPORTED_ON_THIS_DEPLOYMENT');
    expect(error.status).toBe(503);
    expect(error.message).toContain('The org.db file for org org-1');
    expect(error.message).toContain('SQLite-backed');
    expect(error.message).toContain('STORAGE=sqlite');
    expect(error.details).toEqual({ feature: 'The org.db file', orgId: 'org-1' });
  });

  test('binds the same mode twice and rejects a different one', () => {
    bindStorageMode('postgres');
    expect(() => bindStorageMode('postgres')).not.toThrow();

    const error = capture(() => bindStorageMode('sqlite'));

    expect(error).toBeInstanceOf(StorageModeReboundException);
    if (!(error instanceof StorageModeReboundException)) {
      throw new Error('expected StorageModeReboundException');
    }
    expect(error.errorCode).toBe('STORAGE_MODE_REBOUND');
    expect(currentStorageMode()).toBe('postgres');
  });
});

function capture(work: () => unknown): unknown {
  try {
    work();
    return undefined;
  } catch (error) {
    return error;
  }
}
