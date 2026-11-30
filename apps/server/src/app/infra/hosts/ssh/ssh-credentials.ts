import {
  accessSync,
  chmodSync,
  constants,
  copyFileSync,
  mkdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { SshTransport } from '@harnesys/contracts';
import { HostConnectionException } from '../../../domain/host/host.error.ts';
import { classifySshError, sanitizeSshText } from '../../../domain/host/ssh-error.ts';
import type { HostFsLayoutPort } from '../../../domain/machine/host-fs-layout.port.ts';
import type { SecretStorePort } from '../../../domain/secret/secret-store.port.ts';
import { parseVaultRef, vaultStorageKey } from '../../../domain/secret/vault-keys.ts';
import type { SshAuthMaterial } from './ssh-argv.ts';
import { runSshProcess } from './ssh-process.ts';
import { safeRandomName } from './ssh-random.ts';

export const ASKPASS_PASSWORD_ENV = 'HARNESYS_SSH_PASSWORD_FILE';

const ASKPASS_SCRIPT = '#!/bin/sh\ncat "$HARNESYS_SSH_PASSWORD_FILE"\n';
const PASS_PHRASE_STRIP_TIMEOUT_MS = 10_000;

export interface SshCredentialContext {
  auth: SshAuthMaterial;
  env: Record<string, string>;
}

export interface SshCredentialSource {
  layout: HostFsLayoutPort;
  secrets: SecretStorePort;
}

export function expandHomePath(value: string): string {
  if (value === '~') {
    return homedir();
  }
  if (value.startsWith('~/')) {
    return join(homedir(), value.slice(2));
  }
  return value;
}

function tempDir(source: SshCredentialSource): string {
  const dir = join(source.layout.ensureRunDir(), 'ssh', 'tmp');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  return dir;
}

function tempFile(dir: string, created: string[], label: string, mode: number): string {
  const path = join(dir, `${label}-${safeRandomName()}`);
  writeFileSync(path, '', { mode });
  chmodSync(path, mode);
  created.push(path);
  return path;
}

function writeSecretFile(
  dir: string,
  created: string[],
  label: string,
  value: string,
  mode: number,
): string {
  const path = tempFile(dir, created, label, mode);
  writeFileSync(path, value.endsWith('\n') ? value : `${value}\n`, { mode });
  chmodSync(path, mode);
  return path;
}

async function readSecret(
  source: SshCredentialSource,
  orgId: string,
  ref: string,
): Promise<string> {
  const parsed = parseVaultRef(ref);
  if (parsed === null) {
    throw new HostConnectionException(
      'SECRET_MISSING',
      `Secret "${ref}" is missing. Open Vault to add it.`,
    );
  }
  const value = await source.secrets.get(orgId, vaultStorageKey(parsed.kind, parsed.name));
  if (value === null) {
    throw new HostConnectionException(
      'SECRET_MISSING',
      `Secret "${parsed.name}" is missing. Open Vault to add it.`,
    );
  }
  return value;
}

async function stripPassphrase(path: string, passphrase: string): Promise<void> {
  const result = await runSshProcess(['ssh-keygen', '-p', '-P', passphrase, '-N', '', '-f', path], {
    timeoutMs: PASS_PHRASE_STRIP_TIMEOUT_MS,
  });
  if (result.code === 0) {
    return;
  }
  const classified = classifySshError(result.stderr, result.code);
  if (classified === 'PASSPHRASE_WRONG') {
    throw new HostConnectionException(
      'PASSPHRASE_WRONG',
      'The private key passphrase is incorrect.',
    );
  }
  throw new HostConnectionException(
    classified === 'UNKNOWN' ? 'KEY_INVALID' : classified,
    `The private key could not be read: ${sanitizeSshText(result.stderr.trim()) || `exit ${result.code}`}`,
  );
}

async function copyKeyWithOptionalPassphrase(
  sourcePath: string,
  dir: string,
  created: string[],
  passphrase: string | null,
): Promise<string> {
  const copy = tempFile(dir, created, 'key', 0o600);
  copyFileSync(sourcePath, copy);
  chmodSync(copy, 0o600);
  if (passphrase !== null) {
    await stripPassphrase(copy, passphrase);
  }
  return copy;
}

function assertReadableKeyFile(path: string): void {
  try {
    if (!statSync(path).isFile()) {
      throw new Error('not a file');
    }
    accessSync(path, constants.R_OK);
  } catch {
    throw new HostConnectionException('KEY_INVALID', `Key file is not readable: ${path}`);
  }
}

async function materialize(
  source: SshCredentialSource,
  orgId: string,
  transport: SshTransport,
  dir: string,
  created: string[],
): Promise<SshCredentialContext> {
  const auth = transport.auth;
  if (auth.method === 'agent') {
    return { auth: { method: 'agent' }, env: {} };
  }
  if (auth.method === 'password') {
    const password = await readSecret(source, orgId, auth.passwordRef);
    const passwordPath = writeSecretFile(dir, created, 'password', password, 0o600);
    const askpassPath = writeSecretFile(dir, created, 'askpass', ASKPASS_SCRIPT, 0o700);
    return {
      auth: { method: 'password', askpassPath },
      env: {
        SSH_ASKPASS: askpassPath,
        SSH_ASKPASS_REQUIRE: 'force',
        DISPLAY: ':0',
        [ASKPASS_PASSWORD_ENV]: passwordPath,
      },
    };
  }
  if (auth.method === 'key') {
    const key = await readSecret(source, orgId, auth.keyRef);
    const passphrase =
      auth.passphraseRef === undefined ? null : await readSecret(source, orgId, auth.passphraseRef);
    const keyPath = writeSecretFile(dir, created, 'key', key, 0o600);
    if (passphrase === null) {
      return { auth: { method: 'key', keyPath }, env: {} };
    }
    const stripped = await copyKeyWithOptionalPassphrase(keyPath, dir, created, passphrase);
    return { auth: { method: 'key', keyPath: stripped }, env: {} };
  }
  const expanded = expandHomePath(auth.path);
  assertReadableKeyFile(expanded);
  const passphrase =
    auth.passphraseRef === undefined ? null : await readSecret(source, orgId, auth.passphraseRef);
  const keyPath = await copyKeyWithOptionalPassphrase(expanded, dir, created, passphrase);
  return { auth: { method: 'key', keyPath }, env: {} };
}

export async function withMaterializedCredentials<T>(
  source: SshCredentialSource,
  orgId: string,
  transport: SshTransport,
  fn: (context: SshCredentialContext) => Promise<T>,
): Promise<T> {
  if (transport.auth.method === 'agent') {
    return fn({ auth: { method: 'agent' }, env: {} });
  }
  const created: string[] = [];
  const dir = tempDir(source);
  try {
    const context = await materialize(source, orgId, transport, dir, created);
    return await fn(context);
  } finally {
    for (const path of created) {
      rmSync(path, { force: true });
    }
  }
}
