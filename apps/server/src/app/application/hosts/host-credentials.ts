import { accessSync, constants, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { SshAuth } from '@harnesys/contracts';
import { HostConnectionException } from '../../domain/host/host.error.ts';
import type { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { parseVaultRef, vaultStorageKey } from '../../domain/secret/vault-keys.ts';

export interface HostCredentialsInput {
  orgId: string;
  auth: SshAuth;
  secrets: SecretStorePort;
}

export async function assertHostCredentials(input: HostCredentialsInput): Promise<void> {
  if (input.auth.method === 'password') {
    await assertSecret(input, input.auth.passwordRef);
    return;
  }
  if (input.auth.method === 'key') {
    await assertSecret(input, input.auth.keyRef);
    if (input.auth.passphraseRef !== undefined) {
      await assertSecret(input, input.auth.passphraseRef);
    }
    return;
  }
  if (input.auth.method === 'key-file') {
    if (input.auth.passphraseRef !== undefined) {
      await assertSecret(input, input.auth.passphraseRef);
    }
    assertReadableKeyFile(expandHome(input.auth.path));
  }
}

async function assertSecret(input: HostCredentialsInput, ref: string): Promise<void> {
  const parsed = parseVaultRef(ref);
  if (parsed === null) {
    throw new HostConnectionException(
      'SECRET_MISSING',
      `Secret "${ref}" is missing. Open Vault to add it.`,
    );
  }
  const value = await input.secrets.get(input.orgId, vaultStorageKey(parsed.kind, parsed.name));
  if (value === null) {
    throw new HostConnectionException(
      'SECRET_MISSING',
      `Secret "${parsed.name}" is missing. Open Vault to add it.`,
    );
  }
}

function expandHome(value: string): string {
  if (value === '~') {
    return homedir();
  }
  if (value.startsWith('~/')) {
    return join(homedir(), value.slice(2));
  }
  return value;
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
