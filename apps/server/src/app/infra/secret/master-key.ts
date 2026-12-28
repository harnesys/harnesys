import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SecretLockedException } from '../../domain/secret/secret.error.ts';

export type SecretKeyMaterial = Uint8Array<ArrayBuffer>;

export interface MasterKeyOptions {
  masterKey?: string;
}

const MASTER_KEY_BYTES = 32;

export function masterKeyPath(home: string): string {
  return join(home, 'master.key');
}

export function decodeMasterKeyBase64(raw: string): Buffer | null {
  const value = raw.trim();
  if (value === '' || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    return null;
  }
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length !== MASTER_KEY_BYTES) {
    return null;
  }
  if (bytes.toString('base64').replace(/=+$/, '') !== value.replace(/=+$/, '')) {
    return null;
  }
  return bytes;
}

function decodeKey(raw: string): SecretKeyMaterial {
  const bytes = decodeMasterKeyBase64(raw);
  if (bytes === null) {
    throw new SecretLockedException('Invalid master key length');
  }
  const out = new Uint8Array(new ArrayBuffer(MASTER_KEY_BYTES));
  out.set(bytes);
  return out;
}

export function loadMasterKey(
  home: string,
  options: MasterKeyOptions = {},
): SecretKeyMaterial | null {
  const fromConfig = options.masterKey?.trim();
  if (fromConfig) {
    return decodeKey(fromConfig);
  }
  const path = masterKeyPath(home);
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (error) {
    if (isErrno(error, 'ENOENT')) {
      return null;
    }
    throw new SecretLockedException(
      `Unable to read master key: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return decodeKey(raw);
}

export function loadOrCreateMasterKey(
  home: string,
  options: MasterKeyOptions = {},
): SecretKeyMaterial {
  const existing = loadMasterKey(home, options);
  if (existing) {
    return existing;
  }
  const raw = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(MASTER_KEY_BYTES)));
  const path = masterKeyPath(home);
  try {
    writeFileSync(path, Buffer.from(raw).toString('base64'), { mode: 0o600, flag: 'wx' });
    chmodSync(path, 0o600);
    return raw;
  } catch (error) {
    if (!isErrno(error, 'EEXIST')) {
      throw error;
    }
  }
  const reloaded = loadMasterKey(home, {});
  if (reloaded === null) {
    throw new SecretLockedException('Master key disappeared during creation');
  }
  return reloaded;
}

function isErrno(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === code
  );
}
