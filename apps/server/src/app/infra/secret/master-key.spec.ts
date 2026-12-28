import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SecretLockedException } from '../../domain/secret/secret.error.ts';
import { loadMasterKey, loadOrCreateMasterKey, masterKeyPath } from './master-key.ts';

function tempHome(): string {
  return mkdtempSync(join(tmpdir(), 'harnesys-master-key-'));
}

function withHome(run: (home: string) => void): void {
  const home = tempHome();
  try {
    run(home);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

describe('master key', () => {
  test('missing key file returns null', () => {
    withHome((home) => {
      expect(loadMasterKey(home)).toBeNull();
    });
  });

  test('corrupt or unreadable key fails closed and is not overwritten', () => {
    withHome((home) => {
      const path = masterKeyPath(home);
      writeFileSync(path, 'not-a-valid-key');
      expect(() => loadMasterKey(home)).toThrow(SecretLockedException);
      expect(() => loadOrCreateMasterKey(home)).toThrow(SecretLockedException);
      expect(readFileSync(path, 'utf8')).toBe('not-a-valid-key');
    });
    withHome((home) => {
      mkdirSync(masterKeyPath(home));
      expect(() => loadMasterKey(home)).toThrow(SecretLockedException);
    });
  });

  test('creates a 0600 32-byte key and reuses it', () => {
    withHome((home) => {
      const created = loadOrCreateMasterKey(home);
      expect(created).toHaveLength(32);
      expect(statSync(masterKeyPath(home)).mode & 0o777).toBe(0o600);
      const reloaded = loadMasterKey(home);
      expect(reloaded).not.toBeNull();
      expect(Buffer.from(reloaded ?? [])).toEqual(Buffer.from(created));
    });
  });

  test('existing valid key is returned without overwriting the file', () => {
    withHome((home) => {
      const existing = loadOrCreateMasterKey(home);
      const path = masterKeyPath(home);
      const before = readFileSync(path, 'utf8');
      const reloaded = loadOrCreateMasterKey(home);
      expect(Buffer.from(reloaded)).toEqual(Buffer.from(existing));
      expect(readFileSync(path, 'utf8')).toBe(before);
    });
  });
});
